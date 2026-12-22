# Deployment

Nothing in Quarterdeck is tied to one hosting provider, database or log service.

| Part | Options | Chosen by |
| --- | --- | --- |
| Backend | Docker or Node 22 on any server; container services (AWS, Azure, Google Cloud, …); serverless platforms through a template under `deploy/` (included: Vercel) | `qd setup` |
| Frontend | served by the backend (all-in-one image) or separately (web image, any static host) | `QD_API_URL` of the web container |
| Database | SQLite or any PostgreSQL (self-hosted, Neon, Supabase, RDS, Azure …) | `DATABASE_URL` |
| Logs | stdout or file | `LOG_DESTINATION` |

Web app, backend and database in different places, with updates: [Your own deployment repository](own-repository.md).

## All-in-one (Docker)

`deploy/docker/Dockerfile` builds one image with API, CLI and web app. Data lives in `/data` (`quarterdeck.env`, SQLite file). See [Getting started](getting-started.md).

## Serverless and other platforms

The core runs behind a generic Node handler (`apps/api/src/serverless.ts`); platforms only need a thin template under `deploy/`. The easiest way is `qd setup` (see [Setup wizard](setup-wizard.md)), which configures the chosen target for you.

- **Container services** (AWS App Runner/ECS, Azure Container Apps, Google Cloud Run, Kubernetes, Fly, Render, …): run the image from `deploy/docker/Dockerfile` and import the variables that `qd setup` (target “Other platform”) writes.
- **Vercel**: template in `deploy/vercel` (`vercel.json` and a one-line function that loads the handler). `qd setup` creates the project with root directory `deploy/vercel`, sets the variables and deploys. By hand: create a project from your repository with that root directory and set the variables listed in [Configuration](configuration.md).
- **Other function platforms** (e.g. AWS Lambda, Azure Functions): need a small template like `deploy/vercel` that hands requests to `serverless.ts`; contributions welcome.

On serverless platforms the configuration comes only from the platform's environment. Migrations run on the first request of a new instance (with a lock). SQLite is refused there.

**Scheduled jobs.** The daily digest needs something that wakes the server every minute. On a long-running server this is built in (`SCHEDULER=internal`). On function platforms nothing runs in the background: `qd setup` sets `SCHEDULER=off` and a `CRON_SECRET` for Vercel and prints the two addresses a cron service has to call (digest with waiting e-mails, and cloud usage), see [Notifications](notifications.md#daily-digest) and [Cloud usage](cloud-usage.md). Without that call neither happens.

## Separate frontend

```bash
docker build -f deploy/docker/web.Dockerfile -t quarterdeck-web .
docker run -d -p 8081:80 -e QD_API_URL=https://api.example.org/api quarterdeck-web
```

The container writes `config.json` (`apiUrl`) at start; the web app reads it and asks the backend for `/v1/meta`.

**Cookies across domains:** put frontend and API on the same site, e.g. `app.example.org` and `api.example.org`. Some browsers block cookies of a different site: a platform subdomain next to your own domain, and also two names a platform hands out (`my-web.vercel.app` and `my-api.vercel.app` are two sites).

## Changing the database

```bash
qd config check --connect
qd db migrate
```

Data moves with `qd db export` and `qd db import`, see [Backup and moving](backup-and-move.md).

## Request size and skills

Skill uploads (ZIP import, `qd skills push`) may be up to 12 MB for Quarterdeck itself. Some serverless platforms limit request bodies far below that (Vercel functions: about 4.5 MB). Larger skills then fail at the platform with an error such as `413`, before Quarterdeck sees them; keep skills smaller there or use a platform without that limit.
