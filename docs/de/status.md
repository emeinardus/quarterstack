# Funktionsstand

Quarterstack ist in früher Entwicklung. Diese Seite zeigt, was heute funktioniert.

| Funktion | Stand |
| --- | --- |
| Zentrale Konfiguration mit Prüfung, `_FILE`-Secrets, maskierten Secrets | funktioniert |
| Setup-Modus mit Setup-Code und Assistent im Browser; `qs setup` im Terminal, auch ohne Fragen (`--non-interactive`) | funktioniert |
| Server (Docker, Node), Container-Plattformen, Serverless-Einstieg mit Vercel-Vorlage | funktioniert |
| `qs setup`-Ziele: eigener Server, andere Plattform, Betriebs-Repository; Datenbanken: SQLite, PostgreSQL, Neon | funktioniert |
| Betriebs-Repository mit frei wählbaren Orten. Backend: eigener Server über SSH, Vercel, jedes System per Skript. Web-App: mit dem Backend, SFTP, FTPS, GitHub Pages, Skript. Updates als Pull Request | funktioniert; der eigene Server wird mit jedem Stand ausprobiert, die Pakete laufen auf Vercel; einmal komplett mit Vercel, Neon und echtem Webspace eingerichtet |
| SQLite und PostgreSQL | funktioniert |
| Anmeldung: E-Mail und Passwort, OpenID Connect, GitHub; Sitzungen; CSRF-Schutz | funktioniert |
| Konto: Profil, Sprache, Passwort ändern und zurücksetzen, angemeldete Geräte, Konto löschen | funktioniert |
| Übersichtsseite, Seitenleiste, Befehlspalette (⌘K) | funktioniert |
| Projekte und Bereiche (API und Web-App) | funktioniert |
| Aufgaben, Markdown-Notizen, Suche über Projekte, Aufgaben und Notizen | funktioniert |
| Inbox, Tagesnotizen, `[[Links]]` mit Rückverweisen, Tags, Lesezeichen, Teilen vom Handy (Second Brain); mit einem kleinen Graphen je Notiz | funktioniert |
| GitHub: Konten verbinden (auch mehrere und Organisationen), Repositories wählen, Projekten zuordnen | funktioniert |
| GitHub-Daten: Pull Requests und Issues der gewählten Repositories, Abruf auf Knopfdruck, Issue → Aufgabe | funktioniert |
| GitHub-Webhooks: Live-Updates für Pull Requests und Issues, Repository-Umbenennungen | funktioniert |
| Benachrichtigungen: Posteingang, Regeln je Kategorie, E-Mail per SMTP, Resend oder Postmark, Versandprotokoll | funktioniert |
| Push-Nachrichten an Browser und Handys (VAPID, Geräte je Person, erlaubte Push-Dienste) | funktioniert; standardmäßig aus |
| Tagesüberblick: Zusammenfassung zu deiner Zeit und Zeitzone, einmal pro Tag, Posteingang oder E-Mail | funktioniert |
| Automatisches Aktualisieren ohne Webhooks | geplant |
| Snippets, Fokus-Block, Standup, offline lesen und erfassen, Graph einer Notiz ([Alltag](daily-work.md)) | funktioniert |
| Skills-Manager: gespeichert in einem GitHub-Repository, das du wählst oder anlegst (bisher nur gegen einen GitHub-Nachbau erprobt), Claude-Format, Versionen mit Vergleich und Wiederherstellung, ZIP-Import und -Export, Projekte, Kommandozeile (`qs skills`), Zugriffstoken | funktioniert |
| Releases: Übersicht der beobachteten Repositories, Versionsvorschlag aus Conventional Commits, Notes von GitHub, Entwurf oder Veröffentlichung mit Sicherheitsprüfungen | funktioniert |
| Claude-Reviews: Regeln je Repository und Branch, eigene Skills als Review-Anweisung, Lauf im Wegwerf-Container oder lokal, Claude nur lesend, auf Wunsch als eine Review gepostet (genehmigt und mergt nie) | funktioniert; braucht einen dauerhaft laufenden Server. Im veröffentlichten Image braucht es zusätzliche Einrichtung ([Reviews](reviews.md)), bisher nur mit Attrappen erprobt |
| Cloud-Verbrauch: Konten mit verschlüsselten Zugangsdaten, Anbieter-Plugins (JSON-Endpunkt, manuell, eigene über `QS_PLUGINS`), Warnungen bei 80 % und 95 %, gruppiert nach deinen Bereichen | funktioniert; optionale Plugins für Vercel, Neon und Cloudflare (noch nicht mit echten Konten geprüft) |
| Export und Import aller Daten (`qs db export/import`): Sicherungen, SQLite zu PostgreSQL und zurück | funktioniert |
| Beispieldaten: `qs demo load` und `qs demo remove` | funktioniert |
| Einstellungsseite: Schlüssel und Secrets im Browser ändern (Admins), vor dem Schreiben geprüft, Verlauf, Neustart | funktioniert; Secrets lassen sich ersetzen, nie lesen |

Schlüssel mit Status *geplant* in der [Konfiguration](configuration.md) werden schon geprüft, wirken aber noch nicht.

## Noch nicht vorhanden

Das gehört zum Plan für 1.0 und fehlt heute.

- Der GitHub-App-Modus ist gebaut und nur gegen eine Attrappe getestet; zum Nachweis braucht es eine echte GitHub App.
- Ein stabiles Release: Images und Assistent gibt es nur als `edge`-Builds.
- Nachweis der Verbrauchs-Plugins für Vercel, Neon und Cloudflare mit echten Konten; Plugins für AWS und Azure.
- Vertragstests für GitHub, Releases, Reviews, Cloud-Verbrauch und Einstellungen (OpenAPI-Vertrag und Tests für die Kernbereiche gibt es).
- Wird angenommen, wirkt aber nicht: `QUEUE_DRIVER`, `REDIS_URL`, `STORAGE_DRIVER`, `S3_*`.
