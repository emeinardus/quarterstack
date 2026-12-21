# Kommandozeile (qd)

`qd` (Langform `quarterdeck`) steckt in jedem Image und in `apps/cli`. Es liest `QD_ENV_FILE` oder `./quarterdeck.env`.

| Befehl | Was er tut |
| --- | --- |
| `qd setup` | Richtet die Instanz im Terminal ein: Adresse, Datenbank, GitHub (optional), Claude-Token (optional). Erzeugt Secrets, schreibt `quarterdeck.env` und prüft sie. |
| `qd config init` | Legt `quarterdeck.env` mit erzeugten Secrets an (Rechte 600). Überschreibt nie eine vorhandene Datei. |
| `qd config check` | Prüft die gesamte Konfiguration und nennt jedes Problem. Gibt nie Secrets aus. |
| `qd config check --connect` | Verbindet sich zusätzlich mit der Datenbank und meldet offene Migrationen. |
| `qd db migrate` | Führt Datenbank-Migrationen aus. |
| `qd --version` | Gibt die Version aus. |

In Docker: `docker compose run --rm quarterdeck qd config check --connect`.
