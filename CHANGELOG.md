# Changelog

All notable changes. English first, Deutsch darunter. Format: [Keep a Changelog](https://keepachangelog.com/), versions follow [Semantic Versioning](https://semver.org/).

## [0.1.0] – unreleased

First version. Everything is configurable; nothing is tailored to one person or vendor.

### Security

Changes you may notice after an update:

- The first account needs the `Setup-Code` (log, wizard or `qd user first-code`).
- An external sign-in joins an existing account only when its address is confirmed here as well; a password reset confirms it. Admin accounts that already exist count as confirmed.
- Settings and new access tokens ask for the password again after ten minutes. `QD_PLUGINS` and `REVIEW_CLAUDE_BIN` can only be set in the file or environment.
- A new or reset password revokes all access tokens.
- Only admins can start Claude reviews.
- `TRUST_PROXY=true` now means exactly one proxy; give the number or addresses when there are more.
- `qd setup` gives Vercel's variables to production only. Remove the ones an earlier version set for previews.
- API paths are case-sensitive, and form posts are not read.

Also fixed: access tokens could reach session-only routes through another spelling of the path; reviews could read files outside of the checkout and post tokens; one person's offline data and push messages could be seen by the next on the same device; stored cloud credentials could be sent to a new address; webhooks went on for people who lost access to a private repository; sign-in and sign-out could be triggered by other websites; projects could refer to somebody else's area; slow regular expressions in review rules, skills and bookmarks; more IPv6 ranges are refused when reading pages; password guessing inside a session is limited; the answer time of a password reset says nothing about accounts. GitHub Actions and the Claude Code version of the runner image are pinned.

### Added

- Snippets (also in ⌘K), focus block that holds e-mails back, standup summary, offline reading and capture, a drawn graph per note.
- `qd setup` asks for e-mail and Claude reviews; the settings page tests GitHub, OpenID Connect and e-mail.
- Optional usage plugins for Vercel, Neon and Cloudflare Workers (not yet verified with real accounts).
- API contract `contract/openapi.json` (OpenAPI 3.1, generated from the code) and `qd conformance` to check another backend against it.
- GitHub App mode (`GITHUB_AUTH_MODE=app`): connections renew their 8-hour tokens, repositories come from the app's installations, the wizard offers it (not yet verified against a real GitHub App).
- **Setup:** setup mode with a one-time code, browser wizard and `qd setup` for the terminal; targets for your own server, other platforms and Vercel; databases SQLite, PostgreSQL and Neon; one configuration file (`quarterdeck.env`) with `_FILE` secrets and validation of every key.
- **Sign-in:** e-mail and password, OpenID Connect, GitHub; sessions, CSRF protection, access tokens for the command line, sign-in failure limit.
- **Overview:** start page with due and overdue tasks, review requests, activity and cloud quota; sidebar from 768 px; ⌘K search and commands.
- **Account:** profile, saved language, password change, forgotten password by e-mail or `qd user reset-link`, signed-in devices, account deletion.
- **Work:** areas, projects, tasks, Markdown notes with `[[links]]`, tags, inbox, bookmarks, search; share from the phone.
- **GitHub:** several accounts and organizations, repository choice, pull requests and issues, webhooks, issue to task.
- **Releases:** version suggestion from Conventional Commits, notes from GitHub, draft or publish with safety checks.
- **Claude reviews:** rules per repository and branch, your own skills as review instructions, read-only Claude in a throwaway container or locally, posted on your click.
- **Key rotation:** `ENCRYPTION_KEY_PREVIOUS` and `qd keys rotate`.
- **Skills manager:** Claude skill format, versions, ZIP import and export, `qd skills`.
- **Cloud usage:** accounts with encrypted credentials, provider plugins, warnings at 80 % and 95 %.
- **Notifications:** inbox, e-mail (SMTP, Resend, Postmark), push to browsers and phones, daily digest.
- **Operations:** settings page for admins, `qd db export` and `qd db import` (also SQLite to PostgreSQL), `qd demo`, security headers and content security policy, container images published on version tags.
- **Languages:** web interface in English (main language) and German, switchable per browser.
- **Fixed:** the serverless backend (Vercel) crashed at start since web push was added.
- **Documentation** in German and English for every feature and configuration key.

### Known limits

- Several planned features are missing, see [status](docs/en/status.md).
- Real push delivery to Google, Mozilla and Apple, a real GitHub OAuth app and real Claude runs were not exercised outside tests with stand-ins; try them on your instance first.
- Vendor-specific cloud usage plugins are not included; the JSON endpoint and manual accounts are.
- `zod` 3 is used; an advisory on the 4.x line is noted in [security](docs/en/security.md).

---

## [0.1.0] – unveröffentlicht

Erste Version. Alles ist konfigurierbar; nichts ist auf eine Person oder einen Anbieter zugeschnitten.

### Sicherheit

Was nach einem Update auffallen kann:

- Das erste Konto braucht den `Setup-Code` (Log, Assistent oder `qd user first-code`).
- Eine externe Anmeldung wird nur mit einem bestehenden Konto verknüpft, wenn dessen Adresse auch hier bestätigt ist; ein Passwort-Reset bestätigt sie. Bereits vorhandene Admin-Konten gelten als bestätigt.
- Einstellungen und neue Zugriffstoken fragen nach zehn Minuten erneut nach dem Passwort. `QD_PLUGINS` und `REVIEW_CLAUDE_BIN` lassen sich nur in der Datei oder Umgebung setzen.
- Ein neues oder zurückgesetztes Passwort widerruft alle Zugriffstoken.
- Nur Admins können Claude-Reviews starten.
- `TRUST_PROXY=true` bedeutet jetzt genau einen Proxy; bei mehreren gib die Anzahl oder die Adressen an.
- `qd setup` setzt die Variablen bei Vercel nur noch für Production. Entferne die, die eine frühere Version für Previews gesetzt hat.
- Bei API-Pfaden zählt Groß- und Kleinschreibung, und Formular-Posts werden nicht gelesen.

Ebenfalls behoben: Zugriffstoken erreichten mit anderer Schreibweise des Pfads Routen, die nur für Sitzungen gedacht sind; Reviews konnten Dateien außerhalb des Checkouts lesen und Tokens posten; Offline-Daten und Push-Nachrichten einer Person waren für die nächste am selben Gerät sichtbar; gespeicherte Cloud-Zugangsdaten konnten an eine neue Adresse gehen; Webhooks liefen für Personen weiter, die den Zugriff auf ein privates Repository verloren hatten; fremde Websites konnten An- und Abmeldungen auslösen; Projekte konnten auf Bereiche anderer Personen verweisen; langsame reguläre Ausdrücke in Review-Regeln, Skills und Lesezeichen; beim Lesen von Seiten werden mehr IPv6-Bereiche abgelehnt; Passwortraten innerhalb einer Sitzung ist begrenzt; die Antwortzeit beim Passwort-Reset verrät nichts über Konten. GitHub Actions und die Claude-Code-Version des Runner-Images sind fest angegeben.

### Neu

- **Einrichtung:** Setup-Modus mit Einmalcode, Assistent im Browser und `qd setup` im Terminal; Ziele eigener Server, andere Plattformen und Vercel; Datenbanken SQLite, PostgreSQL und Neon; eine Konfigurationsdatei (`quarterdeck.env`) mit `_FILE`-Secrets und Prüfung jedes Schlüssels.
- **Anmeldung:** E-Mail und Passwort, OpenID Connect, GitHub; Sitzungen, CSRF-Schutz, Zugriffstoken für die Kommandozeile, Sperre bei Anmeldefehlern.
- **Arbeit:** Bereiche, Projekte, Aufgaben, Markdown-Notizen mit `[[Links]]`, Tags, Inbox, Lesezeichen, Suche; Teilen vom Handy.
- **GitHub:** mehrere Konten und Organisationen, Repository-Auswahl, Pull Requests und Issues, Webhooks, Issue zu Aufgabe.
- **Releases:** Versionsvorschlag aus Conventional Commits, Notes von GitHub, Entwurf oder Veröffentlichung mit Sicherheitsprüfungen.
- **Claude-Reviews:** Regeln je Repository und Branch, eigene Skills als Review-Anweisung, Claude nur lesend im Wegwerf-Container oder lokal, Posten auf deinen Klick.
- **Skills-Manager:** Claude-Skill-Format, Versionen, ZIP-Import und -Export, `qd skills`.
- **Cloud-Verbrauch:** Konten mit verschlüsselten Zugangsdaten, Anbieter-Plugins, Warnungen bei 80 % und 95 %.
- **Benachrichtigungen:** Posteingang, E-Mail (SMTP, Resend, Postmark), Push an Browser und Handys, Tagesüberblick.
- **Betrieb:** Einstellungsseite für Admins, `qd db export` und `qd db import` (auch SQLite zu PostgreSQL), `qd demo`, Sicherheits-Header und Content-Security-Policy, Container-Images bei Versions-Tags.
- **Sprachen:** Web-Oberfläche auf Englisch (Hauptsprache) und Deutsch, je Browser umschaltbar.
- **Behoben:** Das Serverless-Backend (Vercel) stürzte seit Einführung von Web Push beim Start ab.
- **Dokumentation** auf Deutsch und Englisch zu jeder Funktion und jedem Konfigurationsschlüssel.

### Bekannte Grenzen

- Mehrere geplante Funktionen fehlen, siehe [Funktionsstand](docs/de/status.md).
- Echte Push-Zustellung an Google, Mozilla und Apple, eine echte GitHub-OAuth-App und echte Claude-Läufe wurden nur mit Platzhaltern in Tests geprüft; probiere sie zuerst auf deiner Instanz aus.
- Anbieterspezifische Cloud-Plugins sind nicht dabei; das JSON-Endpunkt-Plugin und manuelle Konten schon.
- Es wird `zod` 3 genutzt; eine Meldung zur 4.x-Linie steht in der [Sicherheits-Doku](docs/de/security.md).
