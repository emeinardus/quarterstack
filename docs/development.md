# Development

Requires Node.js 22 and pnpm.

```bash
pnpm install
pnpm build            # packages, API, CLI, web app
pnpm test             # all tests; PostgreSQL too when TEST_POSTGRES_URL is set
pnpm dev:api          # API on :8080
pnpm dev:web          # web app on :5173 (proxies /api)
pnpm docs:generate    # regenerate contract/configuration.{en,de}.md
```

| Path | Contents |
| --- | --- |
| `packages/config` | configuration schema, loading, validation, masking, key documentation |
| `packages/core` | domain, use cases and ports — no infrastructure, no vendor |
| `packages/db` | Kysely repositories and migrations (PostgreSQL, SQLite) |
| `apps/api` | NestJS API, sign-in providers, setup mode, server and serverless entries |
| `apps/cli` | `qs`; wizard plugins in `src/setup` |
| `apps/web` | React web app (PWA, mobile first) |
| `deploy` | Dockerfiles, Compose, optional platform templates (`deploy/vercel`) |
| `demo` | the demo of the website: invented data and what answers in the browser instead of a backend; `pnpm build:demo` builds it into `dist/demo` |
| `docs/adr` | architecture decisions |
| `contract` | what others rely on: the API as OpenAPI, the list of all configuration keys |

## Rules

- Ports and adapters: the core never imports an adapter; adapters are chosen from configuration in `apps/api/src/create-app.ts`.
- Nothing predefined or vendor-specific in the core (ADR 0002).
- Every configuration key is documented in German and English in `packages/config/src/docs.ts`; a test fails otherwise.
- Every new feature gets a page or section in both languages of the [documentation](https://docs.quarterstack.de). The maintainer keeps it in a separate repository; a pull request describes what has to go in.
- Code, comments and file names in English; SPDX header `AGPL-3.0-only` in every source file.

## Publishing a version

1. Set the version in `packages/config/src/version.ts` and give `CHANGELOG.md` a section `## [x.y.z]`.
2. Push the tag `vx.y.z`, or publish a release with this new tag on GitHub (*Releases → Draft a new release*, marked as a pre-release; the workflow adds files and notes and makes it the latest one). The workflow *release* refuses a tag that does not match and publishes the container images and a GitHub release with `qs.cjs`, `quarterstack-web.zip`, `quarterstack-serverless.zip`, `quarterstack-demo.zip` and `SHA256SUMS`.

Instances with a [deployment repository](https://docs.quarterstack.de/own-repository.html) get a pull request within a day. A tag with a suffix such as `v1.5.0-rc.1` becomes a pre-release that is proposed to nobody. Every push to `main` replaces the files of the `edge` pre-release. `pnpm bundle:release` builds the same files in `dist/release`.
