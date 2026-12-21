# Changelog

All notable changes. English first, Deutsch darunter. Format: [Keep a Changelog](https://keepachangelog.com/), versions follow [Semantic Versioning](https://semver.org/).

## [0.1.0] – unreleased

First version. Everything is configurable; nothing is tailored to one person or vendor.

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
