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

Items also load from MySQL for the selected company. Create and edit items with
category, descriptions, barcode, UOM, kitchen queue, item settings, and multiple
selling prices. Exactly one price must be the default; amounts accept at most
two decimal places. Status changes save through the API. Existing price IDs are
preserved when editing. Item deletion is not available yet. Other business
routes may remain placeholders.

```powershell
npm.cmd run build
npm.cmd run preview
```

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
