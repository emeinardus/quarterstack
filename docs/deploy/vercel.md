# Backend on Vercel with Neon, frontend self-hosted

Vercel is one possible target. The backend runs as a Vercel Function (`apps/api/api/index.js` → the generic handler in `dist/serverless.js`). Configuration comes only from the Vercel project's environment variables; there is no `quarterdeck.env` and no setup wizard on Vercel.

## Vercel project

- Root directory: `apps/api` (settings in `apps/api/vercel.json`, region `fra1`, Node 22)
- Deployment protection: previews only, so the production API is reachable by the frontend

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Set by the Neon integration (Storage → Neon, region Frankfurt) |
| `SESSION_SECRET`, `ENCRYPTION_KEY`, `GITHUB_WEBHOOK_SECRET` | Generated, type *sensitive* |
| `QD_PUBLIC_URL` | URL of the self-hosted frontend |
| `QD_API_URL` | `https://<project>.vercel.app/api` |
| `CORS_ORIGINS` | URL of the self-hosted frontend |

Migrations run on the first request of each new instance; Kysely's migration lock prevents parallel runs. SQLite is refused on serverless.

## Frontend

```bash
docker build -f deploy/docker/web.Dockerfile -t quarterdeck-web .
docker run -d -p 8081:80 -e QD_API_URL=https://quarterdeck-api.vercel.app/api quarterdeck-web
```

The container writes `config.json` with `apiUrl` at start; the web app reads it and asks the backend for `/v1/meta`.

## Swapping the backend

Point `QD_API_URL` of the web container at any other backend that implements the API (for example the all-in-one Docker image). Nothing in the frontend changes.
