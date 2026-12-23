# Entwicklung

Voraussetzung: Node.js 22 und pnpm.

```bash
pnpm install
pnpm build            # Pakete, API, CLI, Web-App
pnpm test             # alle Tests; PostgreSQL zusätzlich mit TEST_POSTGRES_URL
pnpm dev:api          # API auf :8080
pnpm dev:web          # Web-App auf :5173 (leitet /api weiter)
pnpm docs:generate    # contract/configuration.{en,de}.md neu erzeugen
```

| Pfad | Inhalt |
| --- | --- |
| `packages/config` | Konfigurationsschema, Laden, Prüfen, Maskieren, Doku der Schlüssel |
| `packages/core` | Fachlogik, Anwendungsfälle und Ports – ohne Infrastruktur, ohne Anbieter |
| `packages/db` | Kysely-Repositories und Migrationen (PostgreSQL, SQLite) |
| `apps/api` | NestJS-API, Anmelde-Anbieter, Setup-Modus, Server- und Serverless-Einstieg |
| `apps/cli` | `qs`; Assistent-Plugins in `src/setup` |
| `apps/web` | React-Web-App (PWA, mobile first) |
| `deploy` | Dockerfiles, Compose, optionale Plattform-Vorlagen (`deploy/vercel`) |
| `demo` | die Demo der Website: erfundene Daten und was im Browser statt eines Backends antwortet; `pnpm build:demo` baut sie nach `dist/demo` |
| `docs/adr` | Architekturentscheidungen |
| `contract` | worauf sich andere verlassen: die API als OpenAPI, die Liste aller Konfigurationsschlüssel |

## Regeln

- Ports und Adapter: Der Kern importiert nie einen Adapter; Adapter werden in `apps/api/src/create-app.ts` aus der Konfiguration gewählt.
- Nichts vorbelegt oder anbieterspezifisch im Kern (ADR 0002).
- Jeder Konfigurationsschlüssel ist in `packages/config/src/docs.ts` auf Deutsch und Englisch dokumentiert; sonst schlägt ein Test fehl.
- Jede neue Funktion bekommt eine Seite oder einen Abschnitt in beiden Sprachen der [Dokumentation](https://docs.quarterstack.de/de/). Der Maintainer pflegt sie in einem eigenen Repository; ein Pull Request beschreibt, was hinein muss.
- Code, Kommentare und Dateinamen auf Englisch; SPDX-Kopf `AGPL-3.0-only` in jeder Quelldatei.

## Eine Version veröffentlichen

1. Die Version in `packages/config/src/version.ts` setzen und in `CHANGELOG.md` einen Abschnitt `## [x.y.z]` anlegen.
2. Den Tag `vx.y.z` pushen oder auf GitHub ein Release mit diesem neuen Tag veröffentlichen (*Releases → Draft a new release*, als Pre-release markiert; der Workflow ergänzt Dateien und Notes und macht es zum neuesten). Der Workflow *release* lehnt einen Tag ab, der nicht dazu passt, und veröffentlicht die Container-Images sowie ein GitHub-Release mit `qs.cjs`, `quarterstack-web.zip`, `quarterstack-serverless.zip`, `quarterstack-demo.zip` und `SHA256SUMS`.

Instanzen mit einem [Betriebs-Repository](https://docs.quarterstack.de/de/own-repository.html) bekommen innerhalb eines Tages einen Pull Request. Ein Tag mit Zusatz wie `v1.5.0-rc.1` wird eine Vorabversion, die niemandem vorgeschlagen wird. Jeder Push auf `main` ersetzt die Dateien der Vorabversion `edge`. `pnpm bundle:release` baut dieselben Dateien in `dist/release`.
