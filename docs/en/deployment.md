# Deployment

Nothing in Quarterdeck is tied to one hosting provider, database or log service.

| Part | Options | Chosen by |
| --- | --- | --- |
| Backend | Docker or Node 22 on any server; serverless platforms that run a Node HTTP handler (ready setup for Vercel) | where you deploy |
| Frontend | served by the backend (all-in-one image) or separately (web image, any static host) | `QD_API_URL` of the web container |
| Database | SQLite or any PostgreSQL (self-hosted, Neon, Supabase, RDS, Azure …) | `DATABASE_URL` |
| Logs | stdout or file | `LOG_DESTINATION` |

## All-in-one (Docker)

`deploy/docker/Dockerfile` builds one image with API, CLI and web app. Data lives in `/data` (`quarterdeck.env`, SQLite file). See [Getting started](getting-started.md).

## Serverless backend (example: Vercel)

The core runs behind a generic Node handler (`apps/api/src/serverless.ts`). For Vercel the wrapper is `apps/api/api/index.js` plus `apps/api/vercel.json`:

1. Create a Vercel project from the repository, root directory `apps/api`.
2. Add a PostgreSQL database (e.g. Neon from the Vercel marketplace); it sets `DATABASE_URL`.
3. Set `SESSION_SECRET`, `ENCRYPTION_KEY` (`qd config init` generates values), `QD_PUBLIC_URL` (frontend address), `QD_API_URL` (`https://<project>.vercel.app/api` or your own domain), `CORS_ORIGINS` (frontend address).
4. Deployment protection: protect previews only, so the frontend reaches production.

Configuration comes only from the platform's environment variables; there is no wizard on serverless platforms. Migrations run on the first request of a new instance (with a lock). SQLite is refused there.

Other platforms need a similar thin wrapper around `serverless.ts`; application code does not change.

## Separate frontend

```bash
docker build -f deploy/docker/web.Dockerfile -t quarterdeck-web .
docker run -d -p 8081:80 -e QD_API_URL=https://api.example.org/api quarterdeck-web
```

The container writes `config.json` (`apiUrl`) at start; the web app reads it and asks the backend for `/v1/meta`.

**Cookies across domains:** put frontend and API on the same site, e.g. `app.example.org` and `api.example.org`. Some browsers block cookies of a different site (e.g. `*.vercel.app` next to your own domain).

## Changing the database

```bash
qd config check --connect
qd db migrate
```

Moving data from SQLite to PostgreSQL (`qd export` / `qd import`) is planned.
