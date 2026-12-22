# Betrieb und Hosting

Quarterdeck ist an keinen Hoster, keine Datenbank und keinen Log-Dienst gebunden.

| Teil | Möglichkeiten | Gewählt über |
| --- | --- | --- |
| Backend | Docker oder Node 22 auf beliebigem Server; Container-Dienste (AWS, Azure, Google Cloud, …); Serverless-Plattformen über eine Vorlage unter `deploy/` (enthalten: Vercel) | `qd setup` |
| Frontend | vom Backend mit ausgeliefert (All-in-one-Image) oder getrennt (Web-Image, beliebiger statischer Host) | `QD_API_URL` des Web-Containers |
| Datenbank | SQLite oder jedes PostgreSQL (selbst betrieben, Neon, Supabase, RDS, Azure …) | `DATABASE_URL` |
| Logs | stdout oder Datei | `LOG_DESTINATION` |

Web-App, Backend und Datenbank an verschiedenen Orten, mit Updates: [Eigenes Betriebs-Repository](own-repository.md).

## All-in-one (Docker)

`deploy/docker/Dockerfile` baut ein Image mit API, CLI und Web-App. Daten liegen in `/data` (`quarterdeck.env`, SQLite-Datei). Siehe [Schnellstart](getting-started.md).

## Serverless und andere Plattformen

Der Kern läuft hinter einem allgemeinen Node-Handler (`apps/api/src/serverless.ts`); Plattformen brauchen nur eine dünne Vorlage unter `deploy/`. Am einfachsten richtet `qd setup` das gewählte Ziel ein (siehe [Einrichtungsassistent](setup-wizard.md)).

- **Container-Dienste** (AWS App Runner/ECS, Azure Container Apps, Google Cloud Run, Kubernetes, Fly, Render, …): das Image aus `deploy/docker/Dockerfile` ausführen und die Variablen importieren, die `qd setup` (Ziel „Andere Plattform“) schreibt.
- **Vercel**: Vorlage in `deploy/vercel` (`vercel.json` und eine einzeilige Funktion, die den Handler lädt). `qd setup` legt das Projekt mit Root Directory `deploy/vercel` an, setzt die Variablen und deployt. Von Hand: Projekt aus deinem Repository mit diesem Root Directory anlegen und die Variablen aus [Konfiguration](configuration.md) setzen.
- **Andere Funktions-Plattformen** (z. B. AWS Lambda, Azure Functions): brauchen eine kleine Vorlage wie `deploy/vercel`, die Anfragen an `serverless.ts` weitergibt; Beiträge willkommen.

Auf Serverless-Plattformen kommt die Konfiguration nur aus der Umgebung der Plattform. Migrationen laufen beim ersten Aufruf einer neuen Instanz (mit Sperre). SQLite wird dort abgelehnt.

**Geplante Aufgaben.** Der Tagesüberblick braucht etwas, das den Server jede Minute weckt. Auf einem dauerhaft laufenden Server ist das eingebaut (`SCHEDULER=internal`). Auf Funktions-Plattformen läuft nichts im Hintergrund: `qd setup` setzt für Vercel `SCHEDULER=off` und ein `CRON_SECRET` und nennt die zwei Adressen, die ein Cron-Dienst aufrufen muss (Tagesüberblick mit wartenden Mails, und Cloud-Verbrauch), siehe [Benachrichtigungen](notifications.md#tagesüberblick) und [Cloud-Verbrauch](cloud-usage.md). Ohne diesen Aufruf passiert beides nicht.

## Getrenntes Frontend

```bash
docker build -f deploy/docker/web.Dockerfile -t quarterdeck-web .
docker run -d -p 8081:80 -e QD_API_URL=https://api.example.org/api quarterdeck-web
```

Der Container schreibt beim Start `config.json` (`apiUrl`); die Web-App liest sie und fragt das Backend nach `/v1/meta`.

**Cookies über Domains hinweg:** Frontend und API auf dieselbe Website legen, z. B. `app.example.org` und `api.example.org`. Manche Browser blockieren Cookies einer anderen Website: eine Subdomain der Plattform neben deiner eigenen Domain, aber auch zwei Namen, die eine Plattform vergibt (`my-web.vercel.app` und `my-api.vercel.app` sind zwei Websites).

## Datenbank wechseln

```bash
qd config check --connect
qd db migrate
```

Die Daten ziehen mit `qd db export` und `qd db import` um, siehe [Sicherung und Umzug](backup-and-move.md).

## Anfragegröße und Skills

Skill-Uploads (ZIP-Import, `qd skills push`) dürfen für Quarterdeck selbst bis 12 MB groß sein. Manche Serverless-Plattformen begrenzen Anfragen deutlich darunter (Vercel-Funktionen: etwa 4,5 MB). Größere Skills scheitern dort an der Plattform, etwa mit `413`, bevor Quarterdeck sie sieht; auf solchen Plattformen Skills kleiner halten oder eine Plattform ohne diese Grenze nutzen.
