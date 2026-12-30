# PosSystem backend

Spring Boot backend following aiosnova's `server/` Maven layout, Java 21 and
Spring Boot 4.1.1. Company picker and category CRUD APIs are specific to PosSystem
and use JdbcTemplate. Deployment health endpoints run without database access.

## Local execution

Category `description` and item `long_description` are optional and limited to
255 characters in the forms, API validation, and database. Migration V9 converts
both columns to `VARCHAR(255)` and keeps only the first 255 characters of any
existing longer values. Back up the database before applying V9 if those full
descriptions must be retained. Let Flyway apply this migration; do not execute
its SQL separately in Workbench.

From `server/` in PowerShell (JDK 21 required):

```powershell
.\mvnw.cmd spring-boot:run
```

In a second terminal:

```powershell
curl.exe http://127.0.0.1:8081/api/health
curl.exe http://127.0.0.1:8081/actuator/health
```

Package and test:

```powershell
.\mvnw.cmd verify
java -jar target/possystem-server.jar
```

Endpoints:

Orders and Voided Items subscribe to
`/api/{companies|groups}/{ownerId}/orders/live` using WebSocket. The server resolves
the owner's catalog and sends `orders.changed` only after a successful transaction
commit. Creation, edits, transfers and voids notify connected viewers; duplicate
create retries do not notify. Clients reconcile history on connection/reconnection,
send heartbeat messages and retry failed reads automatically. Notifications are
local to the backend process; multiple backend instances require a shared event bus.
The existing private API access model also applies to this endpoint.

Vite proxies company/group WebSocket upgrades. Restart Vite and the backend after
this change. On deployed sites, apply the WebSocket headers in
`deploy/nginx-api.conf.example`; TLS uses `wss://`. Same-origin clients are accepted.
For additional trusted frontend origins, set `POS_WEBSOCKET_ORIGINS` to an explicit
comma-separated list (development defaults: localhost and 127.0.0.1 on port 5175).

| Endpoint | Purpose |
| --- | --- |
| `/api/health` | Service identity, status and deployed commit |
| `/actuator/health` | Spring Boot health |

The server binds to `127.0.0.1:8081`, avoiding the existing aiosnova backend on
8080. Frontend mock login/data remain enabled; this server does not implement
real authentication.

## Category database configuration

The default profile runs without a database. To enable company picker and category
list, detail, create, update and hard-delete APIs, configure MySQL using
environment variables or an ignored `server/.env` file when running from `server/`:

```properties
spring.profiles.active=database
SERVER_PORT=8080
DB_URL=jdbc:mysql://127.0.0.1:3307/possystem
DB_USERNAME=your_database_user
DB_PASSWORD=your_database_password
FLYWAY_ENABLED=false
```

The example is for the imported `.env` properties file. For actual operating-system
environment variables, use `SPRING_PROFILES_ACTIVE=database` instead.
The example uses a separately opened SSH tunnel on port 3307. Adjust the URL for
your database. The database profile defaults to port 8080 for the local Vite
proxy; deployment's `SERVER_PORT=8081` overrides this. Flyway is enabled by default
unless `FLYWAY_ENABLED=false` is configured. Coordinate migrations and development
seeds before enabling them on the shared database. On EC2, set environment values
in `/etc/possystem/backend.env`. The profile requires a working database. Company
and category endpoints have no authentication; keep them private during development.
The category frontend loads, creates and updates backend data. Deletion uses the
hard-delete endpoint after confirmation and displays reference conflicts without
removing the row. Drag handles persist sibling order through
`PUT /api/companies/{companyId}/categories/order`, sending the complete sibling
list, including inactive categories. Ordering is disabled while filters are active;
conflicts require refreshing the list before retrying.
Direct tree dragging previews the insertion point and indentation, then saves on
release without a dialog. Nesting and moving to the top level use the existing
update endpoint. Positioning across parents first updates
the parent, fetches the current sibling list, then saves the order. These are separate
requests; if ordering fails after the parent is saved, the frontend reports the partial
result and requires a refresh. The frontend blocks circular placements, and the server
validates the parent hierarchy. Nesting appends after the new parent's existing children.

## Catalog image storage on EC2

Set `POSSYSTEM_S3_BUCKET=aiosnova-production-storage` and `POSSYSTEM_S3_REGION`
to the shared bucket's region in `/etc/possystem/backend.env`. With the database
profile active, the backend creates the zero-byte `possystem/categories/` marker
on startup if it is missing. The S3 console displays `possystem/` beside
`aiosnova/`. Existing objects are preserved.

The AWS SDK uses the EC2 instance role. Grant it `s3:PutObject`, `s3:DeleteObject` and
`s3:GetObject` under
`arn:aws:s3:::aiosnova-production-storage/possystem/categories/*` and
`arn:aws:s3:::aiosnova-production-storage/possystem/items/*`.
Leaving the bucket setting empty disables initialization. A configured bucket
in AWS that cannot be reached or written causes startup to fail.

Category and item forms accept optional JPEG or PNG images up to 50 MB.
The same company and group catalog URLs support GET, PUT and DELETE on
`/categories/{categoryId}/image`. The item endpoint is `/items/{itemId}/image`. Each record has one private object at
`possystem/categories/{categoryId}/image` or `possystem/items/{encodedItemCode}/photo-{itemId}`. Existing item photos remain readable at their saved keys, including the previous ID-based layout. The application serves the image from S3 through the backend.
Deleting a category or item blocks further access through the API. Its S3 object remains.

### Local MinIO

The backend reads the repository `.env` when started from `server/`. Settings
in `server/.env` take precedence. Set `AVATAR_S3_BUCKET`, `AVATAR_S3_REGION`,
`AVATAR_S3_ENDPOINT`, `AVATAR_S3_ACCESS_KEY` and `AVATAR_S3_SECRET_KEY` to
reuse the local aiosnova MinIO configuration. The bucket must already exist.
The backend uses path-style addressing and the same `possystem/`
prefix as on AWS. When `POSSYSTEM_S3_BUCKET` is set, use the matching
`POSSYSTEM_S3_*` settings instead. On EC2, leave the endpoint unset to use the
AWS SDK's default credential chain.

If local MinIO is unreachable or the bucket is missing, backend startup
continues and logs a warning. Once MinIO is available and the bucket exists,
retry the image upload. The upload itself creates the image object under
the configured prefix.

## Item name and item quantity migration

Apply `V6__add_item_name_and_quantity.sql` through Flyway before running
the updated item API. Coordinate this with whoever manages the shared database.
The migration gives existing items unique initial names in the form `CODE [ID]`
and initializes item quantity to zero. Existing descriptions are preserved;
rename those items and enter their actual counts as needed.

POST and PUT item bodies now require `name` (1–150 characters) and
`itemQuantity` (0–99999999999.999, up to three decimal places). Names are
case-insensitive and unique among non-deleted items per company, including
inactive items. Soft deletion releases the name for reuse; item codes remain
reserved after deletion. A generated marker enforces this name rule in MySQL.
PUT also requires `expectedItemQuantity`, copied from the last GET response.
A changed stock count returns 409 rather than overwriting a newer value;
repeating the same absolute quantity does not add stock again.

V6 creates `item_quantity` as `DECIMAL(14, 3)`. The API uses `BigDecimal` for
`itemQuantity` and `expectedItemQuantity`; both reject negative values and more
than three decimal places.

For example, a stock edit from 25 to 30 uses these fields alongside the other
required item fields and complete price list:

```json
{
  "name": "Vanilla Latte",
  "uomCode": "CUP",
  "itemQuantity": 30,
  "expectedItemQuantity": 25
}
```

This is a manual company-level count in the selected UOM. It does not perform
UOM conversion, maintain an inventory movement ledger, or deduct sales stock.

## Automatic category and item codes

Generate is a read-only preview in the new-category and new-item forms.
Category codes are numeric
strings such as `001`; the separate item prefix field is unchanged. Items use
the selected active category's prefix (`BEV-001`), or plain `001` when no prefix
is configured. Prefixes already ending in `-` do not get another hyphen.

The endpoints are:

```http
POST /api/companies/{companyId}/categories/generate-code
POST /api/companies/{companyId}/items/generate-code
```

The item endpoint takes `{"categoryId": 2}` or `{"categoryId": null}`. Both
return `{"code": "001"}` (with the prefix where applicable). Generation reads
the highest saved numeric code per company and item prefix, then suggests the
next available number. Existing codes are skipped, including soft-deleted item
codes. After `999`, numbering continues with `1000`.

Manual numeric codes also advance generation: an existing `011` produces `012`,
and `BEV-011` produces `BEV-012` within that prefix. Non-numeric codes do not
affect the numeric maximum. With saved `011`, repeated Generate clicks return
`012`; only after `012` is saved does the suggestion become `013`. Cancelling a
form does not advance any counter. The maximum includes soft-deleted item codes.

Generation fills an editable suggestion, not a reserved catalog record. Final
save still checks database uniqueness: concurrent users may see the same preview,
and another user may save it first. Changing the category or closing the form cancels pending
results so a late response cannot overwrite a different form's code.

The legacy `V7__create_code_sequences.sql` migration is retained for Flyway
history compatibility. `V8__drop_code_sequences.sql` removes the unused table
and its counter rows. Apply V8 with the updated read-only generator deployed;
it does not remove category or item records.

## First EC2 setup (Amazon Linux 2023, ARM64)

Use the same reachable EC2 public host and SSH key as the existing frontend
workflow. This workflow uses SSH, not a self-hosted runner.

1. From Windows PowerShell, copy the setup files (replace the key path and host):

   ```powershell
   scp -i "C:\path\ec2.pem" -r deploy ec2-user@EC2_PUBLIC_IP:/home/ec2-user/possystem-deploy
   ```

2. On EC2:

   ```bash
   sudo bash /home/ec2-user/possystem-deploy/setup-backend.sh
   ```

   This installs Corretto 21, creates runtime user `posbackend`, prepares
   `/opt/possystem-backend/releases`, installs a systemd service and permits
   `posdeploy` to restart only this backend service through passwordless sudo.
   Existing `/etc/possystem/backend.env` is preserved. The service is enabled
   for boot but starts only when the first JAR is deployed.

3. Confirm GitHub repository Actions secrets:

   | Secret | Value |
   | --- | --- |
   | `EC2_HOST` | EC2 public hostname or IP, reachable by the GitHub runner |
   | `EC2_USER` | `posdeploy` |
   | `EC2_SSH_KEY` | Complete unencrypted private deployment key |
   | `EC2_KNOWN_HOSTS` | Verified EC2 SSH host key record |

   The matching public deployment key must be in
   `/home/posdeploy/.ssh/authorized_keys`. Keep the existing frontend deployment
   connection settings if they already work. No port 8081 inbound rule is needed.

4. After EC2 setup, add repository Actions **variable**
   `BACKEND_DEPLOY_ENABLED` with value `true` (not a secret).

5. Commit `server/`, `deploy/`, `.gitattributes` and
   `.github/workflows/deploy-backend.yml`, then push to main. The backend workflow
   runs tests, packages a JAR, uploads it over SSH, atomically switches the release,
   restarts the service and checks that health reports the expected commit.
   Pull requests only build/test. Deployment is skipped until the variable is true.
   For a retry, run the whole workflow to create a fresh release ID.

6. On EC2, verify:

   ```bash
   sudo systemctl status possystem-backend --no-pager
   curl -f http://127.0.0.1:8081/api/health
   sudo journalctl -u possystem-backend -n 100 --no-pager
   ```

## Nginx API routing

Back up `/etc/nginx/conf.d/possystem.conf`. Insert the contents of
`deploy/nginx-api.conf.example` **inside the existing HTTPS server block** for
`possystem.aiosnova.com`. Do not replace the whole file or remove Certbot settings.
Then:

```bash
sudo nginx -t && sudo systemctl reload nginx
curl -f --resolve possystem.aiosnova.com:443:127.0.0.1 https://possystem.aiosnova.com/api/health
```

The `/api/` prefix is preserved by `proxy_pass`, and other frontend routes retain
the existing SPA fallback. The backend Actuator is not exposed by this snippet.

The frontend's MSW handlers still intercept its mock APIs. Implement real business
APIs and migrate their frontend handlers before turning mock mode off. An external
`/api/health` request can verify the backend independently of MSW.

## Failure handling

If a deployment fails after switching releases, the script restores the previous
JAR symlink and attempts to restart it. A first deployment has no previous JAR;
inspect the journal and fix/redeploy. This is a single-process restart, so a brief
API interruption is expected. Database rollback is outside this skeleton.

The frontend and backend workflows are independent. A backend deployment does
not roll back the frontend. Old JAR releases and upload files are retained and
need periodic cleanup. Environment values live on EC2, not in GitHub artifacts.

### Standalone POS company/group access

POS uses an independent username/password identity system. One account can belong to multiple company/group catalogs. It does not connect to AIOS Nova accounts or OTP services. Usernames are globally unique and normalized to lowercase; passwords use BCrypt and are never returned. Updating with a blank password keeps the existing hash.

Main owns V26__create_pos_payments.sql. The undeployed account migrations were consolidated into V27__create_pos_accounts_and_access.sql, which creates identities, catalog memberships, sessions and audit records directly, without terminal tables or roles. Use a fresh local database when switching from the previous local-only V26–V31 account migration chain; do not run Flyway repair to relabel those versions. Existing local databases were not modified.

In Accounts, create and edit the shared account identity and its company/group access selections. The standalone /pos demo requires active access to the exact configured catalog, without role-based feature restrictions.

/pos verifies the password and global account status, then opens VITE_POS_CATALOG_ID without a company picker. A configured catalog is required. Login, HTTP requests and WebSocket traffic require active membership for that exact catalog; roles do not restrict POS features. Sessions remain bound to that catalog; runtime requests and WebSocket traffic validate the active account and session. Writes require X-POS-CSRF. All logged-in active accounts can operate orders and edit table layouts and backgrounds. Logout revokes the eight-hour HttpOnly session; the UI checks session status every 15 seconds.

Global account disable or password change revokes all sessions. Removing/pausing a membership revokes that catalog’s sessions while preserving the shared identity and other catalog access. Access changes are recorded without passwords or tokens. Per-company removal is not a global identity hard-delete.

The existing /api/companies/*, /api/groups/* and /api/pos-catalogs/* management endpoints retain their private network/access boundary. The new runtime session layer does not replace production administrator authentication for those management routes. Order records are not yet stamped with account attribution.

Proxy /api/pos-entry/* and /api/pos-runtime/*; enable WebSocket upgrades for the latter. Restart Vite if its proxy configuration changed. HTTPS uses Secure cookies.
