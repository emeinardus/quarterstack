# Schnellstart

## Mit Docker (empfohlen)

```bash
git clone https://github.com/emeinardus/quarterdeck
cd quarterdeck/deploy/compose
docker compose up -d
docker compose logs quarterdeck | grep "Setup-Code"
```

Öffne http://localhost:8080, gib den Setup-Code ein und folge dem [Einrichtungsassistenten](setup-wizard.md). Er schreibt `quarterdeck.env` in das Daten-Volume und startet neu. Das erste Konto, das du anlegst, wird Admin; der Assistent gibt den Code dafür an das Registrierungsformular weiter. Richtest du die Instanz ohne Assistenten ein, steht der `Setup-Code` im Log, oder `qd user first-code` gibt ihn aus.

PostgreSQL statt SQLite: `docker compose --profile postgres up -d` und im Assistenten PostgreSQL wählen. Die Adresse ist dort `postgres://quarterdeck:change-me@postgres:5432/quarterdeck`; ändere das Passwort in `compose.yaml` vor dem ersten Start.

## Ohne Browser

```bash
docker compose run --rm quarterdeck qd setup
docker compose restart quarterdeck   # liest die neue Datei
```

## Einrichtungsassistent ohne Klonen

Jeder grüne Build von `main` veröffentlicht Container-Images (Tag `edge`, kein stabiles Release) und den Assistenten als eine Datei, `qd.cjs` (braucht Node.js 22).

```bash
# qd.cjs aus dem Release „edge“ auf GitHub herunterladen, dann
node qd.cjs setup
```

Er fragt, wie Quarterdeck laufen soll: online an Orten deiner Wahl ([Betriebs-Repository](own-repository.md)) oder mit Docker auf diesem Rechner oder Server. Für den zweiten Weg schreibt er eine `compose.yaml` in den Ordner `Quarterdeck` auf deinem Desktop, die du mit `docker compose up -d` startest. Derselbe Assistent steckt im Image, für einen Rechner ohne Node.js:

```bash
docker run --rm -it -v quarterdeck-data:/data ghcr.io/emeinardus/quarterdeck:edge qd setup
docker run -d --name quarterdeck --restart unless-stopped -p 8080:8080 -v quarterdeck-data:/data ghcr.io/emeinardus/quarterdeck:edge
```

Beide Befehle müssen dasselbe Volume nennen. Die Compose-Datei nutzt ein eigenes; nimm mit ihr `docker compose run` wie oben.

Solange das Repository privat ist, braucht der Download eine GitHub-Anmeldung (`gh release download edge -p qd.cjs`, `docker login ghcr.io`).

## Ohne Docker

Voraussetzung: Node.js 22 und pnpm.

```bash
pnpm install && pnpm build
QD_ENV_FILE=./quarterdeck.env node apps/api/dist/main.js
```

Nach dem Speichern im Assistenten endet der Server: Führe den letzten Befehl noch einmal aus.

## Wie es weitergeht

- Konfiguration prüfen: `qd config check --connect`
- Anmeldemethoden wählen: [Anmeldung](sign-in.md)
- Backend woanders betreiben: [Betrieb und Hosting](deployment.md)
- Einstellungen im Browser ändern: [Einstellungsseite](settings.md)
- Datenbank sichern oder umziehen: [Sicherung und Umzug](backup-and-move.md)
- Widgets und Seiten, hinter denen noch nichts steckt, haben einen Knopf *Einrichten*. Mit Beispieldaten umsehen: `qd login`, dann `qd demo load` ([Kommandozeile](cli.md))
- Neustart hinter einem Prozessmanager: `QD_SUPERVISED=1` setzen (das Docker-Image tut es)
