# Kommandozeile (qd)

`qd` (Langform `quarterdeck`) steckt in jedem Image und in `apps/cli`. Es liest `QD_ENV_FILE` oder `./quarterdeck.env`.

| Befehl | Was er tut |
| --- | --- |
| `qd setup` | Richtet eine Instanz ein: Ziel fürs Backend (eigener Server, andere Plattform, Betriebs-Repository), Datenbank (SQLite, PostgreSQL, neue Neon-Datenbank, …), Adresse der Web-App, Anmeldung. Erzeugt Secrets und wendet die Konfiguration nach deiner Bestätigung auf das gewählte Ziel an. Siehe [Einrichtungsassistent](setup-wizard.md). |
| `qd setup --non-interactive` | Dasselbe ohne Fragen, mit Werten aus Umgebungsvariablen. Siehe [Einrichtungsassistent](setup-wizard.md#ohne-fragen). |
| `qd deploy [--web-only\|--backend-only]` | Bringt Web-App und Backend auf den Stand von `quarterdeck.yaml`. Siehe [Eigenes Betriebs-Repository](own-repository.md). |
| `qd update [--pull-request]` | Setzt `quarterdeck.yaml` auf die neueste Version, in der Datei oder als Pull Request. |
| `qd jobs` | Ruft Tagesüberblick und Verbrauch einmal ab, für Backends, die nicht dauerhaft laufen. |
| `qd config init` | Legt `quarterdeck.env` mit erzeugten Secrets an (Rechte 600). Überschreibt nie eine vorhandene Datei. |
| `qd config check` | Prüft die gesamte Konfiguration und nennt jedes Problem. Gibt nie Secrets aus. |
| `qd config check --connect` | Verbindet sich zusätzlich mit der Datenbank und meldet offene Migrationen. |
| `qd db migrate` | Führt Datenbank-Migrationen aus. |
| `qd db export [--out Datei]` | Schreibt alle Daten in eine Datei (Rechte 600) für Sicherungen und den Umzug zwischen Datenbanken. Siehe [Sicherung und Umzug](backup-and-move.md). |
| `qd db import <Datei>` | Lädt so eine Datei in eine leere Datenbank, ganz oder gar nicht. |
| `qd demo load` / `qd demo remove` | Braucht `qd login` mit einem Token vom Typ `full`. Legt drei Beispielprojekte mit acht Aufgaben und zwei verlinkte Notizen an, alle mit dem Namen `Demo: …`, damit du dich umsehen kannst; `remove` löscht sie wieder (die zwei leeren `Demo:`-Bereiche bleiben). Lädt nicht doppelt. |
| `qd user reset-link <E-Mail>` | Erzeugt einen Einmal-Link (30 Minuten) für ein neues Passwort, für Instanzen ohne E-Mail. Siehe [Dein Konto](account.md). |
| `qd user first-code` | Gibt den `Setup-Code` aus, den das erste Konto braucht. Siehe [Anmeldung](sign-in.md#das-erste-konto). |
| `qd keys rotate` | Schreibt gespeicherte Tokens mit dem neuen `ENCRYPTION_KEY` neu. Siehe [Sicherheit](security.md). |
| `qd conformance <API-Adresse> --email <e>` | Prüft ein Backend gegen den API-Vertrag (Passwort in `QD_PASSWORD`). Legt Daten an, also Testinstanz verwenden. Siehe [HTTP-API](api.md). |
| `qd vapid` | Gibt ein neues Schlüsselpaar für Web Push aus (`WEB_PUSH`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`), fertig für `quarterdeck.env`. Siehe [Push-Nachrichten](push.md). |
| `qd login --url <Adresse> --token <Token>` | Prüft ein persönliches Zugriffstoken und speichert es (Rechte 600). `QD_URL` und `QD_TOKEN` in der Umgebung haben Vorrang. Siehe [Skills](skills.md). |
| `qd logout` | Vergisst das gespeicherte Token. |
| `qd skills list`, `pull <Name> --to <Ordner>`, `push <Ordner>`, `check <Ordner>` | Skills im Terminal verwalten. |
| `qd --version` | Gibt die Version aus. |

In Docker: `docker compose run --rm quarterdeck qd config check --connect`.

Die Einzeldatei `qd.cjs` enthält den SQLite-Treiber nicht. Für Datenbankbefehle auf einer SQLite-Datei führe im Ordner von `qd.cjs` `npm install better-sqlite3` aus oder nutze `qd` im Docker-Image. PostgreSQL funktioniert direkt.
