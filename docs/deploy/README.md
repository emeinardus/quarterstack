# Where Quarterdeck can run

Nothing in Quarterdeck is tied to one hosting provider, database or log service. Pick what you have:

| Part | Options today | How it is chosen |
| --- | --- | --- |
| Backend | Any server with Docker or Node 22 (`deploy/docker/Dockerfile`), or a serverless platform that runs a Node HTTP handler (`apps/api/src/serverless.ts`; a ready setup for [Vercel](vercel.md)) | Where you deploy it |
| Frontend | Served by the backend (all-in-one image) or any static host / the web image (`deploy/docker/web.Dockerfile`) | `QD_API_URL` of the web container |
| Database | SQLite, PostgreSQL (any provider: self-hosted, Neon, Supabase, RDS, Azure …) | `DATABASE_URL` |
| Logs | stdout (collected by Docker, Kubernetes or the platform) or a file | `LOG_DESTINATION`, `LOG_LEVEL`, `LOG_REQUESTS` |
| Telemetry | none | – |
| Cloud usage tracking | Provider plugins behind one port (`UsageProvider`); you add the accounts you want | Accounts in the settings |

Platform-specific files stay thin and outside the core: for Vercel that is `apps/api/api/index.js` and `apps/api/vercel.json`. Supporting another platform means adding such a wrapper, not changing application code.
