# Entwicklung

Voraussetzung: Node.js 22 und pnpm.

```bash
pnpm install
pnpm build            # Pakete, API, CLI, Web-App
pnpm test             # alle Tests; PostgreSQL zusätzlich mit TEST_POSTGRES_URL
pnpm dev:api          # API auf :8080
pnpm dev:web          # Web-App auf :5173 (leitet /api weiter)
pnpm docs:generate    # docs/{de,en}/configuration.md neu erzeugen
```

| Pfad | Inhalt |
| --- | --- |
| `packages/config` | Konfigurationsschema, Laden, Prüfen, Maskieren, Doku der Schlüssel |
| `packages/core` | Fachlogik, Anwendungsfälle und Ports – ohne Infrastruktur, ohne Anbieter |
| `packages/db` | Kysely-Repositories und Migrationen (PostgreSQL, SQLite) |
| `apps/api` | NestJS-API, Anmelde-Anbieter, Setup-Modus, Server- und Serverless-Einstieg |
| `apps/cli` | `qd`; Assistent-Plugins in `src/setup` |
| `apps/web` | React-Web-App (PWA, mobile first) |
| `deploy` | Dockerfiles, Compose, optionale Plattform-Vorlagen (`deploy/vercel`) |
| `docs/adr` | Architekturentscheidungen |

## Regeln

- Ports und Adapter: Der Kern importiert nie einen Adapter; Adapter werden in `apps/api/src/create-app.ts` aus der Konfiguration gewählt.
- Nichts vorbelegt oder anbieterspezifisch im Kern (ADR 0002).
- Jeder Konfigurationsschlüssel ist in `packages/config/src/docs.ts` auf Deutsch und Englisch dokumentiert; sonst schlägt ein Test fehl.
- Jede neue Funktion bekommt eine Seite oder einen Abschnitt in `docs/de` und `docs/en`.
- Code, Kommentare und Dateinamen auf Englisch; SPDX-Kopf `AGPL-3.0-only` in jeder Quelldatei.
