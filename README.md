# PosSystem

Complete React + TypeScript + Vite frontend copied from aiosnova, including all source pages, routes, sidebar, company/module tabs, UI components, translations, themes and public assets.

The Spring Boot backend lives in `server` and uses MySQL, JdbcTemplate, and Flyway. During frontend development, Vite proxies `/api/companies` to `http://localhost:8080`, and MSW passes these requests through. Other modules still use browser demo APIs.

## Run

```powershell
npm.cmd install
npm.cmd run dev
```

Start the configured backend in a separate terminal first:

```powershell
cd server
.\mvnw.cmd spring-boot:run
```

The backend requires a running MySQL instance and local database settings in `server/.env`, imported by `application.properties`. Flyway applies pending migrations during startup. Keep credentials out of Git.

Open http://localhost:5175, use the mock login, and select a company. The company picker loads from MySQL. POS Categories loads the selected company's categories and saves new categories and subcategories through the backend. The Edit dialog updates details, parent, and status through the PUT endpoint and excludes the category and its descendants from parent choices. Required fields and length limits match the API; the current update DTO limits names to 50 characters, while creation allows 150. Save errors stay in the form. Switching companies resets the form and cancels old requests. Deletion and drag ordering remain disabled until their backend endpoints are ready. Item counts are unavailable; the Items page still uses local demo data.

```powershell
npm.cmd run build
npm.cmd run preview
```

The Vite API proxy is for `npm.cmd run dev`. A production deployment or production preview needs a reverse proxy for `/api/companies`; the frontend build alone does not supply one.

## Demo data

Employee, organization, Agent and Knowledge fixtures are retained. A sample Provider and Model are added. Browser API fixtures are registered in `src/mocks/browser.ts` and `src/mocks/handlers/previewHandlers.ts`. Company names are seeded by backend migrations; the picker uses database IDs.

Real authentication, company membership authorization, model calls, and email delivery are not connected. Company-scoped category URLs select a catalog but do not yet authorize the caller. New categories persist in MySQL; edits in remaining demo modules are browser memory only and reset on reload. Unsupported mock API operations return an explicit demo error. Pages that were placeholders in the source remain placeholders.
