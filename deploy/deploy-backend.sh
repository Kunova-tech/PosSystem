#!/usr/bin/env bash
# Executed over SSH as posdeploy; only the service restart needs sudo.
set -euo pipefail
umask 022

version="${1:?Release ID required}"
commit="${2:?Commit SHA required}"
[[ "$version" =~ ^[0-9]+-[0-9]+$ ]]
[[ "$commit" =~ ^[a-f0-9]{40}$ ]]

base=/opt/possystem-backend
incoming="/home/posdeploy/backend-uploads/$version"
release="$base/releases/$version"
next="$base/current.next-$version"
previous=""
if [ -L "$base/current" ]; then
  previous="$(readlink -f "$base/current")"
elif [ -e "$base/current" ]; then
  echo 'current must be a symlink, not a directory.' >&2
  exit 1
fi

test -f /etc/systemd/system/possystem-backend.service
test -s "$incoming/server.jar"
test -s "$incoming/server.jar.sha256"
(cd "$incoming" && sha256sum -c server.jar.sha256)
# Check the exact sudo privilege before switching releases (no service restart).
sudo -n -l /usr/bin/systemctl restart possystem-backend.service > /dev/null
test ! -e "$release"
test ! -e "$next"
test ! -L "$next"

mkdir "$release"
cp "$incoming/server.jar" "$release/server.jar"
printf 'APP_COMMIT=%s\n' "$commit" > "$release/release.env"
chmod 755 "$release"
chmod 644 "$release/server.jar" "$release/release.env"

switched=false
rollback() {
  status=$?
  trap - EXIT
  if [ "$status" -ne 0 ] && [ "$switched" = true ]; then
    if [ -n "$previous" ]; then
      ln -s "$previous" "$next"
      mv -Tf "$next" "$base/current"
      sudo -n /usr/bin/systemctl restart possystem-backend.service || true
      echo "Backend deployment failed; restored $previous" >&2
    else
      echo 'First backend deployment failed; inspect the service journal.' >&2
    fi
  fi
  exit "$status"
}
trap rollback EXIT

ln -s "$release" "$next"
mv -Tf "$next" "$base/current"
switched=true
sudo -n /usr/bin/systemctl restart possystem-backend.service

healthy=false
for attempt in $(seq 1 30); do
  if body="$(curl --fail --silent --show-error --max-time 3 http://127.0.0.1:8081/api/health)" \
    && printf '%s' "$body" | grep -Fq "$commit" \
    && curl --fail --silent --show-error --max-time 3 \
      http://127.0.0.1:8081/actuator/health > /dev/null; then
    healthy=true
    break
  fi
  sleep 2
done

if [ "$healthy" != true ]; then
  echo 'Backend did not become healthy with the expected commit.' >&2
  exit 1
fi
echo "Backend deployed: $commit ($release)"
