# PosSystem

React + TypeScript + Vite frontend based on aiosnova, with the complete sidebar,
shared UI components, translations and themes. Business pages are blank except
System > Core. POS has its own sidebar with a Main Sidebar return link.

## Frontend

```powershell
npm.cmd install
npm.cmd run dev
```

Open http://localhost:5175. Guests go to `/login`. Use the prefilled
`demo@aios.dev` email and click Sign In; no code request or OTP input is needed.
This is mock authentication, not real backend authentication.

```powershell
npm.cmd run build
npm.cmd run preview
```

Company, employee and other preview data are provided by browser MSW handlers.
Mock edits reset on reload. Real business APIs and database persistence are not
implemented. Preview initialization is in `src/mocks/previewSession.ts`.

## Spring Boot backend

`server/` contains an independent Java 21 / Spring Boot 4.1.1 Maven skeleton
following aiosnova's backend layout. It exposes `/api/health` and
`/actuator/health` on `127.0.0.1:8081`. No original database, credentials,
authentication, AI services or business backend code have been copied.

See [server/README.md](server/README.md) for local startup and EC2 installation.

## Deployment

- Frontend: `.github/workflows/deploy.yml`, built on GitHub and uploaded via SSH.
- Backend: `.github/workflows/deploy-backend.yml`, tests/packages a JAR and
  restarts the EC2 systemd service after switching releases.
- Backend deployment is skipped until the repository variable
  `BACKEND_DEPLOY_ENABLED=true` is set after one-time EC2 setup.
- Templates and scripts are in `deploy/`; frontend mock mode remains enabled.
- Domain: `https://possystem.aiosnova.com`.
