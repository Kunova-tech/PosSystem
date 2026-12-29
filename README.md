# PosSystem

React + TypeScript + Vite frontend based on aiosnova, with shared UI components,
translations, themes, and a standalone POS sidebar. The Spring Boot backend in
`server/` uses Java 21, JdbcTemplate, MySQL, and Flyway.

## Frontend

```powershell
npm.cmd install
npm.cmd run dev
```

Open http://localhost:5175. Guests go to `/login`. Use the prefilled
`demo@aios.dev` email and click Sign In; no code request or OTP input is needed.
This is mock authentication, not backend authentication.

Select a company to load its categories from MySQL. Categories can be created
and edited, including their parent and status. Status badges also toggle Active/Inactive
directly, updating after the API succeeds. The parent selector excludes the
category and its descendants. The current update DTO limits names to 50
characters, while creation allows 150. Switching companies resets the form and
cancels old requests. Delete actions are shown only for inactive categories.
Category deletion requires confirmation and permanently
removes the selected category after the API succeeds. Categories with known
subcategories cannot be confirmed for deletion; server conflicts remain visible
in the dialog. Drag handles save category order within the same
parent. Drag vertically to pick an insertion point and horizontally to change the
indentation (right to nest, left to move out). The insertion line and highlighted
parent preview the move; releasing saves directly without a dialog. Escape cancels.
Category branches stay together and circular placements are blocked.
Clear search and select All statuses to reorder; refresh after an ordering
conflict before retrying. Category item counts are unavailable.

Items also load from MySQL for the selected company. Item names are required,
up to 150 characters, and unique among non-deleted items within a company.
Names can be reused after soft deletion; item codes remain reserved.
New category and item forms offer a Generate button beside the code field.
Category codes are numeric (`001`); item codes use the selected category's
optional prefix (`BEV-001`), otherwise numeric codes. Generation only previews
the next number after the highest saved numeric code in that company/prefix.
Repeated clicks and cancelled forms do not reserve or record numbers. Saving
`011` makes the next suggestion `012` (or `BEV-012` after saved `BEV-011`).
Codes remain editable and final save enforces uniqueness.
The item form places Category before Item code and previews its prefix in the
placeholder. Changing category refreshes a generated code; manually entered or
edited codes and existing items' codes are preserved.
Item quantity is a manually maintained count in the item's UOM, with up to
three decimal places; it is not automatically deducted by sales or split by outlet.
Create and edit items with
category, descriptions, barcode, UOM, kitchen queue, item settings, and multiple
selling prices. Exactly one price must be the default; amounts accept at most
two decimal places. Status changes save through the API. Existing price IDs are
preserved when editing. Inactive items show a delete action in place of Edit.
After confirmation, the API soft-deletes the item and the frontend removes it
only after success. Its database record and prices remain. If deletion fails,
cancel and refresh before retrying. Migration V5 must be applied before using
the updated item queries. Other business
routes may remain placeholders.

Categories and Items share `PosDirectory.css`, aligned with System Core's
Employee directory and forms: shared search controls, toolbar spacing, table
typography, viewport-filling panels, footer height and form control dimensions.
Both tables use System Core's pagination controls with automatic row fitting or
10/25/50/100/200 rows per page. Pagination runs in the frontend over the fetched
company catalog. Category pagination counts visible tree rows; searching,
filtering or expanding/collapsing branches resets the page. Dragging still saves
the complete sibling order, including categories on other pages.

```powershell
npm.cmd run build
npm.cmd run preview
```

Run the table-fitting regression checks with `npm.cmd test`. Employees,
Organization positions and POS tables share `tableRowFitting.ts`: it observes
only the scroll container, ignores unchanged sizes, coalesces animated viewport
resizes and stabilizes row-count boundaries. Keep fitting logic in this shared
controller so changes are covered by the same regression tests.

During development, Vite proxies `/api/companies` to `http://localhost:8080`, and
MSW passes these requests through. Production hosting and preview require an
appropriate API reverse proxy; the frontend build does not supply one.

## Spring Boot backend

The default profile runs the deployment health endpoints without a database on
`127.0.0.1:8081`. Company, category and item APIs use the explicit `database` profile.
For local database development, configure an ignored `server/.env` file:

```properties
SPRING_PROFILES_ACTIVE=database
SERVER_PORT=8080
DB_URL=jdbc:mysql://127.0.0.1:3307/possystem
DB_USERNAME=your_database_user
DB_PASSWORD=your_database_password
FLYWAY_ENABLED=false
```

The example URL assumes a separate SSH tunnel on local port 3307. Adjust it for
your database. Keep credentials out of Git. `FLYWAY_ENABLED=false` prevents local
startup from applying migrations to a shared database; schema changes and seed
migrations need to be coordinated before enabling Flyway.

Start the backend in another terminal:

```powershell
cd server
.\mvnw.cmd spring-boot:run
```

The database profile defaults to port 8080 for the existing Vite proxy.
`SERVER_PORT` overrides this, so deployment can continue using port 8081.
See [server/README.md](server/README.md) for verification and EC2 installation.

## Deployment

- Frontend: `.github/workflows/deploy.yml`, built on GitHub and uploaded via SSH.
- Backend: `.github/workflows/deploy-backend.yml`, tests/packages a JAR and
  restarts the EC2 systemd service after switching releases.
- Backend deployment is skipped until the repository variable
  `BACKEND_DEPLOY_ENABLED=true` is set after one-time EC2 setup.
- Templates and scripts are in `deploy/`; mock authentication remains enabled.
- Domain: `https://possystem.aiosnova.com`.

## Remaining demo functionality

Employee, organization, Agent and Knowledge fixtures remain in browser MSW
handlers. Real authentication, company membership authorization, model calls,
and email delivery are not connected. Company-scoped URLs select a catalog but
do not authorize access. Categories and items persist in MySQL; changes in remaining demo
modules reset on reload. Company/group seed data is supplied by backend
migrations; the picker uses database IDs.

## Standalone POS demo

Run `npm.cmd run dev` and open http://localhost:5175/pos.
Configure `VITE_POS_USERNAME`, `VITE_POS_PASSWORD` and `VITE_POS_CATALOG_ID`
in the backend process environment. On EC2, use `/etc/possystem/backend.env`
and restart `possystem-backend` after changes; no frontend rebuild is needed.
Despite their legacy names, these settings are read only by the backend.
The standalone entry posts credentials to `/api/pos-entry/login` and receives
only the configured catalog ID on success. Missing settings disable login.
Use an existing `pos_catalogs.id`; this entry ignores the management sidebar
selection. Refreshing requires login again. This demo entry check does not add
sessions or account authorization to the existing catalog APIs.
For local development, start the backend on port 8080 with those environment
variables set (Vite's `.env` does not configure the Java process).
The build includes both `index.html` and `posfedemo.html`.
Vite dev and preview serve `/pos` and `/pos/` using the standalone
HTML entry. Production hosts must internally rewrite those paths to
`/posfedemo.html`; see `deploy/nginx-api.conf.example` for Nginx configuration.
The existing database POS APIs do not enforce account-to-company authorization;
server authentication and permission checks are required before production use.

### POS floor-plan backgrounds

Floor-plan backgrounds use the existing catalog S3 storage configuration.
Each active catalog stores its image at possystem/table-backgrounds/{catalogId}/image.
The backend proxies image reads and writes, so the bucket can remain private.
The first successful load migrates an existing browser background only if no cloud image exists; failed migrations retain the local copy.
Configure POSSYSTEM_S3_BUCKET and POSSYSTEM_S3_REGION with the existing EC2 IAM role permissions for this prefix. Local custom endpoints follow the existing catalog image configuration.
Deploy both frontend and backend to enable this feature. No database migration is required.
