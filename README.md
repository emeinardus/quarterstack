# Quarterstack

A self-hosted developer dashboard: projects and tasks, GitHub pull requests, reviews and releases from all your organisations, a second brain, a skills manager in Claude's skill format, optional Claude Code reviews with your own subscription, and cloud usage tracking for the providers you use. Mobile first, runs in any browser, installable as a PWA.

![The start page: pull requests waiting for a review, due tasks and the latest changes](docs/images/today.webp)

Nothing is tailored to one person or vendor: you choose where the backend runs, which database it uses, where logs go and which cloud accounts are tracked. Documentation: [Deutsch](https://github.com/emeinardus/quarterstack-docs/tree/main/content/de) · [English](https://github.com/emeinardus/quarterstack-docs/tree/main/content/en). The landing page and the demo are in [quarterstack-website](https://github.com/emeinardus/quarterstack-website).

> Status: early development, not ready for general use. The core works, but parts of the plan are still missing. See [what works and what is missing](https://github.com/emeinardus/quarterstack-docs/blob/main/content/en/status.md). Real push delivery and real Claude runs have only been exercised with stand-ins.

## Set it up

The setup wizard asks one question at a time and puts Quarterstack where you want it: on a server of your own, on Vercel with your web space, or on this computer with Docker. You need Node.js 22. Download `qs.cjs` from the [releases](https://github.com/emeinardus/quarterstack/releases), then:

```bash
node qs.cjs setup
```

More: [Setup wizard](https://github.com/emeinardus/quarterstack-docs/blob/main/content/en/setup-wizard.md) · [Your own deployment repository](https://github.com/emeinardus/quarterstack-docs/blob/main/content/en/own-repository.md), which also brings updates as pull requests.

### With Docker and the source code

```bash
git clone https://github.com/emeinardus/quarterstack
cd quarterstack/deploy/compose
docker compose up -d
docker compose logs quarterstack | grep "Setup-Code"
```

Open http://localhost:8080, enter the setup code and follow the wizard. It writes `quarterstack.env` into the data volume and restarts the instance. Without a browser: `docker compose run --rm quarterstack qs setup`, then `docker compose restart quarterstack`.

Afterwards: change settings under *More → Settings*, back up with `qs db export`, and fill the instance with example data to look around (`qs login`, then `qs demo load`; see [command line](https://github.com/emeinardus/quarterstack-docs/blob/main/content/en/cli.md)).

## Configuration

Everything the instance needs lives in **one place**: `quarterstack.env` (see [`quarterstack.env.example`](quarterstack.env.example)), or the platform's environment variables on serverless hosts. `KEY_FILE` secrets are supported. The server validates everything at start and reports every problem at once:

```bash
qs config check --connect
```

## Development

Requires Node.js 22 and pnpm.

```bash
pnpm install
pnpm build          # packages, API, CLI and web app
pnpm test           # unit and repository tests (PostgreSQL too when TEST_POSTGRES_URL is set)
pnpm dev:api        # API on :8080 (setup mode until configured)
pnpm dev:web        # web app on :5173 with API proxy
```

| Path | Contents |
| --- | --- |
| `packages/config` | Configuration schema, loading, validation, secret masking |
| `packages/core` | Domain, use cases and ports (no infrastructure, no vendor) |
| `packages/db` | Kysely repositories and migrations for PostgreSQL and SQLite |
| `apps/api` | NestJS API, setup mode, server and serverless entries |
| `deploy` | Docker images and optional platform templates (e.g. `deploy/vercel`) |
| `apps/cli` | `qs` command line |
| `apps/web` | React web app (PWA, mobile first) |

## License

[GNU Affero General Public License v3.0 only](LICENSE). If you run a modified version for others over a network, you must offer them its source code.

The license covers the code, not the name: please give a product of your own that is based on it a different name and logo. You need Quarterstack under other terms? [Ask](https://github.com/emeinardus).

Contributions are welcome as pull requests: [Contributing](CONTRIBUTING.md), [contributor agreement](CLA.md).
