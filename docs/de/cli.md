# Kommandozeile (qd)

`qd` (Langform `quarterdeck`) steckt in jedem Image und in `apps/cli`. Es liest `QD_ENV_FILE` oder `./quarterdeck.env`.

| Befehl | Was er tut |
| --- | --- |
| `qd setup` | Richtet eine Instanz ein: Ziel fürs Backend (eigener Server, andere Plattform, Vercel, …), Datenbank (SQLite, PostgreSQL, neue Neon-Datenbank, …), Adresse der Web-App, Anmeldung. Erzeugt Secrets und wendet die Konfiguration nach deiner Bestätigung auf das gewählte Ziel an. Siehe [Einrichtungsassistent](setup-wizard.md). |
| `qd config init` | Legt `quarterdeck.env` mit erzeugten Secrets an (Rechte 600). Überschreibt nie eine vorhandene Datei. |
| `qd config check` | Prüft die gesamte Konfiguration und nennt jedes Problem. Gibt nie Secrets aus. |
| `qd config check --connect` | Verbindet sich zusätzlich mit der Datenbank und meldet offene Migrationen. |
| `qd db migrate` | Führt Datenbank-Migrationen aus. |
| `qd --version` | Gibt die Version aus. |

In Docker: `docker compose run --rm quarterdeck qd config check --connect`.
