# Kommandozeile (qs)

`qs` (Langform `quarterstack`) steckt in jedem Image und in `apps/cli`. Es liest `QS_ENV_FILE` oder `./quarterstack.env`.

| Befehl | Was er tut |
| --- | --- |
| `qs setup [--lang en\|de]` | Richtet eine Instanz ein: wie und wo sie läuft, Adresse, Datenbank, Anmeldung. Probiert alles aus, fragt nach deiner Zustimmung und setzt es um. `--source besitzer/name` nimmt Quarterstack aus einem Fork. Siehe [Einrichtungsassistent](setup-wizard.md). |
| `qs setup --non-interactive` | Dasselbe ohne Fragen, mit Werten aus Umgebungsvariablen. Siehe [Einrichtungsassistent](setup-wizard.md#ohne-fragen). |
| `qs deploy [--web-only\|--backend-only]` | Bringt Web-App und Backend auf den Stand von `quarterstack.yaml`. Siehe [Eigenes Betriebs-Repository](own-repository.md). |
| `qs update [--pull-request]` | Setzt `quarterstack.yaml` auf die neueste Version, in der Datei oder als Pull Request. |
| `qs jobs` | Ruft Tagesüberblick und Verbrauch einmal ab, für Backends, die nicht dauerhaft laufen. |
| `qs config init` | Legt `quarterstack.env` mit erzeugten Secrets an (Rechte 600). Überschreibt nie eine vorhandene Datei. |
| `qs config check` | Prüft die gesamte Konfiguration und nennt jedes Problem. Gibt nie Secrets aus. |
| `qs config check --connect` | Verbindet sich zusätzlich mit der Datenbank und meldet offene Migrationen. |
| `qs db migrate` | Führt Datenbank-Migrationen aus. |
| `qs db export [--out Datei]` | Schreibt alle Daten in eine Datei (Rechte 600) für Sicherungen und den Umzug zwischen Datenbanken. Siehe [Sicherung und Umzug](backup-and-move.md). |
| `qs db import <Datei>` | Lädt so eine Datei in eine leere Datenbank, ganz oder gar nicht. |
| `qs demo load` / `qs demo remove` | Braucht `qs login` mit einem Token vom Typ `full`. Legt drei Beispielprojekte mit acht Aufgaben und zwei verlinkte Notizen an, alle mit dem Namen `Demo: …`, damit du dich umsehen kannst; `remove` löscht sie wieder (die zwei leeren `Demo:`-Bereiche bleiben). Lädt nicht doppelt. |
| `qs user reset-link <E-Mail>` | Erzeugt einen Einmal-Link (30 Minuten) für ein neues Passwort, für Instanzen ohne E-Mail. Siehe [Dein Konto](account.md). |
| `qs user first-code` | Gibt den `Setup-Code` aus, den das erste Konto braucht. Siehe [Anmeldung](sign-in.md#das-erste-konto). |
| `qs keys rotate` | Schreibt gespeicherte Tokens mit dem neuen `ENCRYPTION_KEY` neu. Siehe [Sicherheit](security.md). |
| `qs conformance <API-Adresse> --email <e>` | Prüft ein Backend gegen den API-Vertrag (Passwort in `QS_PASSWORD`). Legt Daten an, also Testinstanz verwenden. Siehe [HTTP-API](api.md). |
| `qs vapid` | Gibt ein neues Schlüsselpaar für Web Push aus (`WEB_PUSH`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`), fertig für `quarterstack.env`. Siehe [Push-Nachrichten](push.md). |
| `qs login --url <Adresse> --token <Token>` | Prüft ein persönliches Zugriffstoken und speichert es (Rechte 600). `QS_URL` und `QS_TOKEN` in der Umgebung haben Vorrang. Siehe [Skills](skills.md). |
| `qs logout` | Vergisst das gespeicherte Token. |
| `qs skills list`, `pull <Name> --to <Ordner>`, `push <Ordner>`, `check <Ordner>` | Skills im Terminal verwalten. |
| `qs --version` | Gibt die Version aus. |

In Docker: `docker compose run --rm quarterstack qs config check --connect`.

Die Einzeldatei `qs.cjs` enthält den SQLite-Treiber nicht. Für Datenbankbefehle auf einer SQLite-Datei führe im Ordner von `qs.cjs` `npm install better-sqlite3` aus oder nutze `qs` im Docker-Image. PostgreSQL funktioniert direkt.
