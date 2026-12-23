# Betrieb und Hosting

Quarterstack ist an keinen Hoster, keine Datenbank und keinen Log-Dienst gebunden.

| Teil | Möglichkeiten | Gewählt über |
| --- | --- | --- |
| Backend | ein eigener Server mit Docker oder Node 22; Container-Dienste (AWS, Azure, Google Cloud, …); Funktions-Plattformen | [Betriebs-Repository](own-repository.md) oder `qs setup` |
| Frontend | vom Backend mit ausgeliefert (All-in-one-Image) oder getrennt (Web-Image, beliebiger statischer Host) | `QS_API_URL` des Web-Containers |
| Datenbank | SQLite oder jedes PostgreSQL (selbst betrieben, Neon, Supabase, RDS, Azure …) | `DATABASE_URL` |
| Logs | stdout oder Datei | `LOG_DESTINATION` |

Web-App, Backend und Datenbank an verschiedenen Orten, mit Updates: [Eigenes Betriebs-Repository](own-repository.md).

## All-in-one (Docker)

`deploy/docker/Dockerfile` baut ein Image mit API, CLI und Web-App. Daten liegen in `/data` (`quarterstack.env`, SQLite-Datei). Siehe [Schnellstart](getting-started.md).

## Serverless und andere Plattformen

Der Kern läuft hinter einem allgemeinen Node-Handler (`apps/api/src/serverless.ts`); Plattformen brauchen nur eine dünne Vorlage unter `deploy/`. Am einfachsten richtet `qs setup` das gewählte Ziel ein (siehe [Einrichtungsassistent](setup-wizard.md)).

- **Container-Dienste** (AWS App Runner/ECS, Azure Container Apps, Google Cloud Run, Kubernetes, Fly, Render, …): das Image aus `deploy/docker/Dockerfile` ausführen und die Variablen importieren, die `qs setup` (Ziel „Andere Plattform“) schreibt.
- **Funktions-Plattformen:** Jede Version enthält `quarterstack-serverless.zip` mit einem Node-Handler in `api/index.js`. Ein [Betriebs-Repository](own-repository.md) bringt es zu Vercel oder über ein Skript auf jede andere Plattform. Wer bei Vercel stattdessen aus dem Quellcode bauen will, nimmt die Vorlage `deploy/vercel`: ein Projekt mit diesem Root Directory und den Variablen aus der [Konfiguration](configuration.md).

Auf Serverless-Plattformen kommt die Konfiguration nur aus der Umgebung der Plattform. Migrationen laufen beim ersten Aufruf einer neuen Instanz (mit Sperre). SQLite wird dort abgelehnt.

**Geplante Aufgaben.** Der Tagesüberblick braucht etwas, das den Server jede Minute weckt. Auf einem dauerhaft laufenden Server ist das eingebaut (`SCHEDULER=internal`). Auf Funktions-Plattformen läuft nichts im Hintergrund: `qs setup` setzt `SCHEDULER=off` und ein `CRON_SECRET`, und zwei Adressen müssen regelmäßig aufgerufen werden (Tagesüberblick mit wartenden Mails, und Cloud-Verbrauch). Ein Betriebs-Repository macht das selbst; sonst nimmst du einen Cron-Dienst, siehe [Benachrichtigungen](notifications.md#tagesüberblick) und [Cloud-Verbrauch](cloud-usage.md). Ohne diesen Aufruf passiert beides nicht.

## Getrenntes Frontend

```bash
docker build -f deploy/docker/web.Dockerfile -t quarterstack-web .
docker run -d -p 8081:80 -e QS_API_URL=https://api.example.org/api quarterstack-web
```

Der Container schreibt beim Start `config.json` (`apiUrl`); die Web-App liest sie und fragt das Backend nach `/v1/meta`.

**Cookies über Domains hinweg:** Frontend und API auf dieselbe Website legen, z. B. `app.example.org` und `api.example.org`. Manche Browser blockieren Cookies einer anderen Website: eine Subdomain der Plattform neben deiner eigenen Domain, aber auch zwei Namen, die eine Plattform vergibt (`my-web.vercel.app` und `my-api.vercel.app` sind zwei Websites).

## Datenbank wechseln

```bash
qs config check --connect
qs db migrate
```

Die Daten ziehen mit `qs db export` und `qs db import` um, siehe [Sicherung und Umzug](backup-and-move.md).

## Anfragegröße und Skills

Skill-Uploads (ZIP-Import, `qs skills push`) dürfen für Quarterstack selbst bis 12 MB groß sein. Manche Serverless-Plattformen begrenzen Anfragen deutlich darunter (Vercel-Funktionen: etwa 4,5 MB). Größere Skills scheitern dort an der Plattform, etwa mit `413`, bevor Quarterstack sie sieht; auf solchen Plattformen Skills kleiner halten oder eine Plattform ohne diese Grenze nutzen.
