# ADR 0003: Deployment targets and database providers are wizard plugins

Status: accepted (2026-12-21)

## Context

Quarterstack is open source and must not be tailored to one person's infrastructure. Backends may run on an own server, container services (AWS, Azure, Google Cloud, …) or function platforms (Vercel, …); databases may be SQLite, any PostgreSQL, or a managed service. On serverless platforms the browser wizard cannot write configuration.

## Decision

- The repository ships no platform configuration inside the application. Platform templates live under `deploy/` (`deploy/docker`, `deploy/vercel`).
- `qs setup`, run on the operator's computer, is the wizard for every installation. It asks for the backend target, the database, the web app address and sign-in, then applies the configuration to the chosen target.
- Targets (since [0005](0005-deployment-repository-without-code.md) the places in `apps/cli/src/deploy`) and database providers (`DatabaseOption`) are plugins listed in `apps/cli/src/setup/registry.ts`. Provider tokens are used only during the run and never stored. Nothing is written or sent before the operator confirms the summary.

## Consequences

- New platforms are one file plus, if needed, a template under `deploy/`.
- A deployment that used the former `apps/api/vercel.json` must switch its root directory to `deploy/vercel` (the wizard does this).
