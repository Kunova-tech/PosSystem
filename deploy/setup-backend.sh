#!/usr/bin/env bash
# Run once on Amazon Linux 2023: sudo bash deploy/setup-backend.sh
set -euo pipefail
test "$(id -u)" -eq 0 || { echo 'Run this script with sudo.' >&2; exit 1; }
source /etc/os-release
test "$ID" = amzn && test "$VERSION_ID" = 2023 || {
  echo 'This setup script requires Amazon Linux 2023.' >&2; exit 1;
}
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
dnf install -y java-21-amazon-corretto-headless
java21="$(rpm -ql java-21-amazon-corretto-headless | grep '/bin/java$' | head -n 1)"
test -x "$java21"
"$java21" -version

id -u posdeploy > /dev/null 2>&1 || useradd --create-home --shell /bin/bash posdeploy
id -u posbackend > /dev/null 2>&1 || useradd --system --no-create-home --shell /sbin/nologin posbackend
install -d -o posdeploy -g posdeploy -m 755 /opt/possystem-backend
install -d -o posdeploy -g posdeploy -m 755 /opt/possystem-backend/releases
install -d -o posdeploy -g posdeploy -m 700 /home/posdeploy/backend-uploads
install -d -o root -g root -m 755 /etc/possystem
if [ ! -f /etc/possystem/backend.env ]; then
  install -o root -g root -m 600 "$script_dir/backend.env.example" /etc/possystem/backend.env
fi

unit_tmp="$(mktemp)"
sudo_tmp="$(mktemp)"
trap 'rm -f "$unit_tmp" "$sudo_tmp"' EXIT
sed "s|/usr/lib/jvm/java-21-amazon-corretto/bin/java|$java21|" \
  "$script_dir/possystem-backend.service" > "$unit_tmp"
install -o root -g root -m 644 "$unit_tmp" /etc/systemd/system/possystem-backend.service
systemd-analyze verify /etc/systemd/system/possystem-backend.service

printf '%s\n' 'posdeploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart possystem-backend.service' > "$sudo_tmp"
visudo -cf "$sudo_tmp"
install -o root -g root -m 440 "$sudo_tmp" /etc/sudoers.d/possystem-backend
systemctl daemon-reload
systemctl enable possystem-backend.service
echo 'Backend prepared. Enable GitHub variable BACKEND_DEPLOY_ENABLED=true and deploy the first JAR.'
echo 'The service starts on the first deployment; no JAR is installed by setup.'
