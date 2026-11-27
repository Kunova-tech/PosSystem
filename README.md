# PosSystem

Complete React + TypeScript + Vite frontend copied from aiosnova, including all source pages, routes, sidebar, company/module tabs, UI components, translations, themes and public assets.

No backend source, database, credentials, environment files, tunnels or backend startup scripts are included. Vite has no API proxy. All demo API responses run in the browser through MSW, including in the production preview.

## Run

```powershell
npm.cmd install
npm.cmd run dev
```

Open http://localhost:5175. The workspace opens directly to POS Categories with the standalone POS sidebar from `feature/pos-sidebar`, a sample session and Acme Retail selected. The sidebar starts expanded on reload. Main Sidebar opens System → Core (Employees, Organization, Roles & Access, Activity); all other main navigation sections are hidden. Categories and Items include the branch's local mock data. To preview login, open `/login`, use `demo@aios.dev`, click **Send OTP**, then enter `123456` and sign in. No email is sent.

```powershell
npm.cmd run build
npm.cmd run preview
```

## Demo data

The original company, employee, organization, Agent and Knowledge fixtures are retained. A sample Provider and Model are added. Demo session setup lives in `src/mocks/previewSession.ts`; browser API fixtures are registered in `src/mocks/browser.ts` and `src/mocks/handlers/previewHandlers.ts`.

This is a frontend preview: model calls, email delivery, real authentication and backend-only actions are not connected. Unsupported API operations return an explicit demo error instead of contacting the original backend. Demo edits are browser memory only and reset on reload. Pages that were placeholders in the source remain placeholders.
