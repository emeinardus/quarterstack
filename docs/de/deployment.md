# Betrieb und Hosting

Quarterdeck ist an keinen Hoster, keine Datenbank und keinen Log-Dienst gebunden.

| Teil | Möglichkeiten | Gewählt über |
| --- | --- | --- |
| Backend | Docker oder Node 22 auf beliebigem Server; Serverless-Plattformen, die einen Node-HTTP-Handler ausführen (fertig eingerichtet für Vercel) | wohin du deployst |
| Frontend | vom Backend mit ausgeliefert (All-in-one-Image) oder getrennt (Web-Image, beliebiger statischer Host) | `QD_API_URL` des Web-Containers |
| Datenbank | SQLite oder jedes PostgreSQL (selbst betrieben, Neon, Supabase, RDS, Azure …) | `DATABASE_URL` |
| Logs | stdout oder Datei | `LOG_DESTINATION` |

## All-in-one (Docker)

`deploy/docker/Dockerfile` baut ein Image mit API, CLI und Web-App. Daten liegen in `/data` (`quarterdeck.env`, SQLite-Datei). Siehe [Schnellstart](getting-started.md).

## Backend auf einer Serverless-Plattform (Beispiel: Vercel)

Der Kern läuft hinter einem allgemeinen Node-Handler (`apps/api/src/serverless.ts`). Für Vercel ist die Hülle `apps/api/api/index.js` plus `apps/api/vercel.json`:

1. Vercel-Projekt aus dem Repository anlegen, Root Directory `apps/api`.
2. Eine PostgreSQL-Datenbank anbinden (z. B. Neon aus dem Vercel-Marketplace); sie setzt `DATABASE_URL`.
3. `SESSION_SECRET`, `ENCRYPTION_KEY` (Werte erzeugt `qd config init`), `QD_PUBLIC_URL` (Adresse des Frontends), `QD_API_URL` (`https://<projekt>.vercel.app/api` oder eigene Domain) und `CORS_ORIGINS` (Adresse des Frontends) setzen.
4. Deployment Protection nur für Previews, damit das Frontend die Production erreicht.

Die Konfiguration kommt nur aus den Umgebungsvariablen der Plattform; einen Assistenten gibt es dort nicht. Migrationen laufen beim ersten Aufruf einer neuen Instanz (mit Sperre). SQLite wird dort abgelehnt.

Andere Plattformen brauchen eine ähnlich dünne Hülle um `serverless.ts`; am Anwendungscode ändert sich nichts.

## Getrenntes Frontend

```bash
docker build -f deploy/docker/web.Dockerfile -t quarterdeck-web .
docker run -d -p 8081:80 -e QD_API_URL=https://api.example.org/api quarterdeck-web
```

Der Container schreibt beim Start `config.json` (`apiUrl`); die Web-App liest sie und fragt das Backend nach `/v1/meta`.

**Cookies über Domains hinweg:** Frontend und API auf dieselbe Website legen, z. B. `app.example.org` und `api.example.org`. Manche Browser blockieren Cookies einer anderen Website (z. B. `*.vercel.app` neben deiner eigenen Domain).

## Datenbank wechseln

```bash
qd config check --connect
qd db migrate
```

Daten von SQLite nach PostgreSQL umziehen (`qd export` / `qd import`) ist geplant.
