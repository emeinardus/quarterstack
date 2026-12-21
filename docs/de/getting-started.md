# Schnellstart

## Mit Docker (empfohlen)

```bash
git clone https://github.com/emeinardus/quarterdeck
cd quarterdeck/deploy/compose
docker compose up -d
docker compose logs quarterdeck | grep "Setup-Code"
```

Öffne http://localhost:8080, gib den Setup-Code ein und folge dem [Einrichtungsassistenten](setup-wizard.md). Er schreibt `quarterdeck.env` in das Daten-Volume und startet neu. Das erste Konto, das du anlegst, wird Admin.

PostgreSQL statt SQLite: `docker compose --profile postgres up -d` und im Assistenten PostgreSQL wählen.

## Ohne Browser

```bash
docker compose run --rm quarterdeck qd setup
```

## Ohne Docker

Voraussetzung: Node.js 22 und pnpm.

```bash
pnpm install && pnpm build
QD_ENV_FILE=./quarterdeck.env node apps/api/dist/main.js
```

## Wie es weitergeht

- Konfiguration prüfen: `qd config check --connect`
- Anmeldemethoden wählen: [Anmeldung](sign-in.md)
- Backend woanders betreiben: [Betrieb und Hosting](deployment.md)
- Einstellungen im Browser ändern: [Einstellungsseite](settings.md)
- Datenbank sichern oder umziehen: [Sicherung und Umzug](backup-and-move.md)
- Mit Beispieldaten umsehen: `qd login`, dann `qd demo load` ([Kommandozeile](cli.md))
- Neustart hinter einem Prozessmanager: `QD_SUPERVISED=1` setzen (das Docker-Image tut es)
