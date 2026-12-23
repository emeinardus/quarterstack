# 2. Nothing is predefined or tied to one vendor

Status: accepted

Quarterstack is open source. No person, organisation, area, cloud provider or log service is hard-coded or seeded.

- Areas ("Bereiche") are user-defined groups for projects, cloud accounts and review rules. A fresh instance has none.
- Cloud usage is tracked through `UsageProvider` plugins registered in a `UsageProviderRegistry`. Vercel, Neon, Cloudflare, AWS or Azure are possible providers, none is special.
- Hosting: the core runs as a long-running server or behind a generic serverless handler; platform files are thin templates under `deploy/`, never inside the application (ADR 0003).
- Logs go to stdout or a file, chosen by the operator. There is no telemetry.
- One standard theme; branding is not configurable.
