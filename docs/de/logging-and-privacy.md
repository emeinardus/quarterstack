# Logging und Datenschutz

- **Was:** strukturierte JSON-Zeilen. `LOG_LEVEL` bestimmt den Detailgrad (Standard `info`). `LOG_REQUESTS=true` ergänzt eine Zeile je Anfrage mit Methode, Pfad, Status und Dauer – nie Inhalte, Header oder Cookies.
- **Wohin:** `LOG_DESTINATION=stdout` (Standard; Docker, Kubernetes oder die Plattform sammeln es) oder `file:/pfad/zur/datei.log`.
- **Nie geloggt:** Secrets. Schlüssel wie `DATABASE_URL`, `SESSION_SECRET`, Tokens, Passwörter, `Authorization`- und `Cookie`-Header werden durch `[redacted]` ersetzt.
- **Keine Telemetrie:** Quarterstack sendet nichts an das Projekt oder an Anbieter. Ausgehende Verbindungen gehen nur zu Diensten, die du konfigurierst (Datenbank, GitHub, Anmelde-Anbieter, Cloud-Anbieter).
