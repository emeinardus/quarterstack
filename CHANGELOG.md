# Changelog

All notable changes. English first, Deutsch darunter. Format: [Keep a Changelog](https://keepachangelog.com/), versions follow [Semantic Versioning](https://semver.org/).

## [0.1.0] – 2026-12-23

The first version. Nothing is tailored to one person or vendor: web app, backend and database run where you want.

Set it up with `qs.cjs` below: `node qs.cjs setup` ([guide](https://docs.quarterstack.de/getting-started.html)). Look around first in the [demo](https://demo.quarterstack.de).

### What is in it

- **Start page:** due tasks, pull requests waiting for your review, the latest changes, cloud quota. On the phone, on the desktop, installable as an app.
- **Work:** areas, projects and tasks; notes in an editor that shows them as they will look, linked with each other and stored as Markdown; inbox, bookmarks, snippets, search with ⌘K. Capturing and reading work offline.
- **Standup and digest:** one saved card per day with your commits, finished tasks and reviews; a daily digest at your time.
- **GitHub:** several accounts and organisations, pull requests and issues, repositories become projects if you want.
- **Releases:** the next version suggested from the commits, notes from GitHub, as a draft or published.
- **Claude reviews:** with your own subscription and your own skills as instructions. Nothing is posted until you say so, unless you set a rule for it.
- **Skills:** Claude skills, edited in the browser and kept with their versions in a GitHub repository of yours.
- **Cloud usage:** a warning before an account reaches its limit.
- **Notifications:** inbox, e-mail, push messages.
- **Setup:** a wizard in English and German that tries out every login and sets everything up. A small repository of yours then proposes new versions as pull requests. Backend: own server with Docker, Vercel, any other system by script. Web app: with the backend, web space (SFTP, FTPS), GitHub Pages, script. Database: SQLite or any PostgreSQL.
- **Sign-in:** e-mail and password, GitHub, OpenID Connect. Stored tokens are encrypted, access tokens can be revoked, your data can be exported.
- **Command line and API:** `qs`, and an API described in `contract/openapi.json`.

### Known limits

- This is early software. Make backups, and read [what works today](https://docs.quarterstack.de/status.html).
- Push messages, GitHub Apps, Claude reviews and the usage plugins for Vercel, Neon and Cloudflare were tested with stand-ins, not with every real service.
- Claude reviews need a server that keeps running; they are not possible on Vercel.

---

## [0.1.0] – 23.12.2026

Die erste Version. Nichts ist auf eine Person oder einen Anbieter zugeschnitten: Web-App, Backend und Datenbank laufen, wo du willst.

Einrichten mit `qs.cjs`: `node qs.cjs setup` ([Anleitung](https://docs.quarterstack.de/de/getting-started.html)). Zum Umsehen gibt es die [Demo](https://demo.quarterstack.de).

### Was drin ist

- **Startseite:** fällige Aufgaben, Pull Requests, die auf dein Review warten, die letzten Änderungen, Cloud-Kontingente. Am Handy, am Rechner, als App installierbar.
- **Arbeit:** Bereiche, Projekte und Aufgaben; Notizen in einem Editor, der sie gleich so zeigt, wie sie aussehen, untereinander verlinkt und als Markdown gespeichert; Inbox, Lesezeichen, Snippets, Suche mit ⌘K. Erfassen und Lesen gehen offline.
- **Standup und Tagesüberblick:** eine gespeicherte Karte pro Tag mit Commits, erledigten Aufgaben und Reviews; ein Tagesüberblick zu deiner Uhrzeit.
- **GitHub:** mehrere Konten und Organisationen, Pull Requests und Issues, Repositories werden auf Wunsch zu Projekten.
- **Releases:** Vorschlag für die nächste Version aus den Commits, Notes von GitHub, als Entwurf oder veröffentlicht.
- **Claude-Reviews:** mit deinem eigenen Abo und deinen Skills als Anweisung. Gepostet wird erst, wenn du es sagst, außer du legst eine Regel dafür an.
- **Skills:** Claude-Skills, im Browser bearbeitet und mit ihren Versionen in einem GitHub-Repository von dir.
- **Cloud-Verbrauch:** eine Warnung, bevor ein Konto sein Limit erreicht.
- **Benachrichtigungen:** Inbox, E-Mail, Push-Nachrichten.
- **Einrichtung:** ein Assistent auf Deutsch und Englisch, der jeden Zugang ausprobiert und alles einrichtet. Ein kleines Repository von dir schlägt danach neue Versionen als Pull Request vor. Backend: eigener Server mit Docker, Vercel, jedes andere System per Skript. Web-App: beim Backend, Webspace (SFTP, FTPS), GitHub Pages, Skript. Datenbank: SQLite oder jedes PostgreSQL.
- **Anmeldung:** E-Mail und Passwort, GitHub, OpenID Connect. Gespeicherte Tokens sind verschlüsselt, Zugriffstokens lassen sich zurückziehen, deine Daten exportieren.
- **Kommandozeile und API:** `qs` und eine API, beschrieben in `contract/openapi.json`.

### Bekannte Grenzen

- Das ist frühe Software. Mach Sicherungen und lies, [was heute funktioniert](https://docs.quarterstack.de/de/status.html).
- Push-Nachrichten, GitHub Apps, Claude-Reviews und die Verbrauchs-Plugins für Vercel, Neon und Cloudflare sind mit Nachbauten getestet, nicht mit jedem echten Dienst.
- Claude-Reviews brauchen einen Server, der durchläuft; bei Vercel gehen sie nicht.
