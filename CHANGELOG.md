# Changelog

All notable changes. English first, Deutsch darunter. Format: [Keep a Changelog](https://keepachangelog.com/), versions follow [Semantic Versioning](https://semver.org/).

## [0.1.0] – unreleased

First version. Everything is configurable; nothing is tailored to one person or vendor.

### After the second test

- **New name:** Quarterstack, with the command `qs` and settings that start with `QS_`.
- **Documentation** has a repository and versions of its own: [quarterstack-docs](https://github.com/emeinardus/quarterstack-docs).
- **Demo:** `pnpm build:demo` builds a demo that runs in the browser alone, with invented data; every release has it as `quarterstack-demo.zip`.
- **Contributions** need the [contributor agreement](CLA.md). The code stays under the AGPL-3.0.
- **Notes:** a large editor that shows the note as it looks (headings, lists, checklists, tables, links to notes), saved by itself. Notes stay Markdown.
- **Standup:** one saved card per day, with your commits, *No entry* for empty days, and older days to look up.
- **Repositories become projects** when you choose them, if you want, in the area you pick. Projects can be moved to another area, and the area stands behind each project in the menu.
- **Export your data** as a zip under *Account*. After signing up, Quarterstack asks where you are and sets your time zone.
- **Terminal wizard:** asks for the language first (English or German), large headings, colours with a meaning, menus with the arrow keys, progress while waiting. Everything goes into one folder on the desktop, with a file to start it again by double click. It says at the start what should be ready, notices a database that belongs to a Quarterstack already, tries a web space several times and can upload the web app from your computer.
- **On this computer:** the wizard writes a `compose.yaml` that starts as it is. Before, the settings it wrote never reached the container.
- **Fixed:** choosing a skills repository failed with "Failed to fetch" when web app and backend have different addresses. Backends on function platforms could hang for good behind a connection pooler (Neon, PgBouncer), because the lock of a schema check stayed behind. An unreachable server is named in plain words, and reading is tried a second time.

### Easier start

- New terminal wizard: in English or German, in plain words, one question at a time. `<` goes back, every answer can be changed from the summary and after a failure, everything is tried out at once, and at the end it waits for the deployment and names what is left to do.
- Fixed: Vercel refused to create the project, and creating a deployment repository failed late when the GitHub account lacked the right `workflow`.
- Your own deployment repository: `qs setup` creates a small GitHub repository that deploys Quarterstack and proposes new versions as pull requests. Places are chosen separately and none is preselected. Backend: own server over SSH, Vercel, any other system by script. Web app: together with the backend, SFTP, FTPS, GitHub Pages, script. New commands `qs deploy`, `qs update` and `qs jobs`. It replaces the wizard's former Vercel target.
- Database: a compose file for PostgreSQL on a server of its own, a note when a link is not encrypted, help with provider certificates.
- The web app works under every address that reaches the server, not only the configured one (localhost and the address in the network, for example).
- Connect GitHub on the GitHub page: copy the values, paste client id and secret, done.
- The browser wizard has three steps: setup code, address and database, GitHub. Everything else is set up where it is used.
- Widgets and pages with nothing behind them have a *Set up* button.
- *New project …* right in the capture form.
- Skills live in a GitHub repository of yours. The skills manager starts by choosing one or creating it; every change is a commit, and changes on GitHub are taken over. Skills you already have are copied into it.
- GitHub data older than ten minutes is fetched when you look at it.

### Security

Changes you may notice after an update:

- The first account needs the `Setup-Code` (log, wizard or `qs user first-code`).
- An external sign-in joins an existing account only when its address is confirmed here as well; a password reset confirms it. Admin accounts that already exist count as confirmed.
- Settings and new access tokens ask for the password again after ten minutes. `QS_PLUGINS` and `REVIEW_CLAUDE_BIN` can only be set in the file or environment.
- A new or reset password revokes all access tokens.
- Only admins can start Claude reviews.
- `TRUST_PROXY=true` now means exactly one proxy; give the number or addresses when there are more.
- `qs setup` gives Vercel's variables to production only. Remove the ones an earlier version set for previews.
- API paths are case-sensitive, and form posts are not read.

Also fixed: access tokens could reach session-only routes through another spelling of the path; reviews could read files outside of the checkout and post tokens; one person's offline data and push messages could be seen by the next on the same device; stored cloud credentials could be sent to a new address; webhooks went on for people who lost access to a private repository; sign-in and sign-out could be triggered by other websites; projects could refer to somebody else's area; slow regular expressions in review rules, skills and bookmarks; more IPv6 ranges are refused when reading pages; password guessing inside a session is limited; the answer time of a password reset says nothing about accounts. GitHub Actions and the Claude Code version of the runner image are pinned.

### Fixed

- **Setup:** the GitHub callback address was wrong; running the wizard again no longer replaces the encryption and session keys; the browser wizard tries the database before it saves, lets you choose the SQLite file, checks the address on its own step, works with Enter and says when you have to start the server again; `qs setup` asks again instead of ending after a mistyped address, and `--non-interactive` works. The example file no longer reads its comments as values, and a backslash before an "n" survives in stored values.
- **Server:** a lost PostgreSQL connection no longer ends the process; cloud accounts whose credentials cannot be read no longer break the start page; a sync no longer undoes a project assignment or brings back a removed repository; an export is one moment of a running instance; an http OpenID Connect provider works and an unreachable one leads back to the sign-in page; an API address of its own is allowed by the content security policy.
- **Vercel:** the wizard switches the built-in scheduler off, creates a `CRON_SECRET` and names the addresses a cron has to call; the app says so when nothing triggers the digest.
- **Claude reviews:** the image brings `git` and the `docker` command, and `REVIEW_WORK_DIR` makes them possible when Quarterstack runs in a container; *Try again* starts a new review.
- **Releases:** the suggestion reads the newest commits of long comparisons; publishing with the key of a saved draft is refused.
- **Web app:** reviews, releases and copying work on plain http addresses; offline start after a single visit, also for projects; captures are sent once with several tabs open and no longer hold each other up; sign-out on phones and in the folded sidebar; archived projects can be seen and restored; removing a repository and archiving a project ask first; errors of the settings page show next to *Save*; search results open the task, project, bookmark or inbox entry; an admin can make a new webhook secret; larger touch targets and an icon of its own for every entry.

### Added

- Snippets (also in ⌘K), focus block that holds e-mails back, standup summary, offline reading and capture, a drawn graph per note.
- `qs setup` asks for e-mail and Claude reviews; the settings page tests GitHub, OpenID Connect and e-mail.
- Optional usage plugins for Vercel, Neon and Cloudflare Workers (not yet verified with real accounts).
- API contract `contract/openapi.json` (OpenAPI 3.1, generated from the code) and `qs conformance` to check another backend against it.
- GitHub App mode (`GITHUB_AUTH_MODE=app`): connections renew their 8-hour tokens, repositories come from the app's installations, the wizard offers it (not yet verified against a real GitHub App).
- **Setup:** setup mode with a one-time code, browser wizard and `qs setup` for the terminal; targets for your own server, other platforms and Vercel; databases SQLite, PostgreSQL and Neon; one configuration file (`quarterstack.env`) with `_FILE` secrets and validation of every key.
- **Sign-in:** e-mail and password, OpenID Connect, GitHub; sessions, CSRF protection, access tokens for the command line, sign-in failure limit.
- **Overview:** start page with due and overdue tasks, review requests, activity and cloud quota; sidebar from 768 px; ⌘K search and commands.
- **Account:** profile, saved language, password change, forgotten password by e-mail or `qs user reset-link`, signed-in devices, account deletion.
- **Work:** areas, projects, tasks, Markdown notes with `[[links]]`, tags, inbox, bookmarks, search; share from the phone.
- **GitHub:** several accounts and organizations, repository choice, pull requests and issues, webhooks, issue to task.
- **Releases:** version suggestion from Conventional Commits, notes from GitHub, draft or publish with safety checks.
- **Claude reviews:** rules per repository and branch, your own skills as review instructions, read-only Claude in a throwaway container or locally, posted on your click.
- **Key rotation:** `ENCRYPTION_KEY_PREVIOUS` and `qs keys rotate`.
- **Skills manager:** Claude skill format, versions, ZIP import and export, `qs skills`.
- **Cloud usage:** accounts with encrypted credentials, provider plugins, warnings at 80 % and 95 %.
- **Notifications:** inbox, e-mail (SMTP, Resend, Postmark), push to browsers and phones, daily digest.
- **Operations:** settings page for admins, `qs db export` and `qs db import` (also SQLite to PostgreSQL), `qs demo`, security headers and content security policy, container images published on version tags.
- **Languages:** web interface in English (main language) and German, switchable per browser.
- **Fixed:** the serverless backend (Vercel) crashed at start since web push was added.
- **Documentation** in German and English for every feature and configuration key.

### Known limits

- Several planned features are missing, see [status](https://github.com/emeinardus/quarterstack-docs/blob/main/content/en/status.md).
- Real push delivery to Google, Mozilla and Apple, a real GitHub OAuth app and real Claude runs were not exercised outside tests with stand-ins; try them on your instance first.
- Vendor-specific cloud usage plugins are not included; the JSON endpoint and manual accounts are.
- `zod` 3 is used; an advisory on the 4.x line is noted in [security](https://github.com/emeinardus/quarterstack-docs/blob/main/content/en/security.md).

---

## [0.1.0] – unveröffentlicht

Erste Version. Alles ist konfigurierbar; nichts ist auf eine Person oder einen Anbieter zugeschnitten.

### Nach dem zweiten Test

- **Notizen:** ein großer Editor, der die Notiz zeigt, wie sie aussieht (Überschriften, Listen, Checklisten, Tabellen, Links zu Notizen), und von selbst speichert. Notizen bleiben Markdown.
- **Standup:** eine gespeicherte Karte pro Tag, mit deinen Commits, *Kein Eintrag* an leeren Tagen und älteren Tagen zum Nachsehen.
- **Repositories werden zu Projekten**, wenn du sie auswählst und das möchtest, im Bereich deiner Wahl. Projekte lassen sich in einen anderen Bereich verschieben, und im Menü steht der Bereich hinter jedem Projekt.
- **Daten exportieren** als ZIP unter *Konto*. Nach der Registrierung fragt Quarterstack, wo du bist, und setzt deine Zeitzone.
- **Assistent im Terminal:** fragt zuerst nach der Sprache (Englisch oder Deutsch), große Überschriften, Farben mit Bedeutung, Menüs mit Pfeiltasten, Fortschritt beim Warten. Alles landet in einem Ordner auf dem Desktop, mit einer Datei zum erneuten Start per Doppelklick. Er sagt am Anfang, was bereitliegen sollte, erkennt eine Datenbank, die schon zu einem Quarterstack gehört, versucht einen Webspace mehrmals und kann die Web-App von deinem Rechner hochladen.
- **Auf diesem Rechner:** Der Assistent schreibt eine `compose.yaml`, die so startet, wie sie ist. Vorher kamen seine Einstellungen nie im Container an.
- **Behoben:** Ein Skill-Repository zu wählen scheiterte mit „Failed to fetch“, wenn Web-App und Backend verschiedene Adressen haben. Backends auf Function-Plattformen konnten hinter einem Connection-Pooler (Neon, PgBouncer) dauerhaft hängen, weil die Sperre einer Schema-Prüfung zurückblieb. Ein nicht erreichbarer Server wird verständlich benannt, und Lesezugriffe werden ein zweites Mal versucht.

### Einfacher Einstieg

- Neuer Assistent im Terminal: auf Deutsch oder Englisch, in verständlichen Worten, eine Frage nach der anderen. `<` geht zurück, jede Antwort lässt sich in der Zusammenfassung und nach einem Fehler ändern, alles wird sofort ausprobiert, und am Ende wartet er auf die Veröffentlichung und nennt, was noch zu tun ist.
- Behoben: Vercel lehnte das Anlegen des Projekts ab, und das Anlegen eines Betriebs-Repositorys scheiterte erst spät, wenn dem GitHub-Account das Recht `workflow` fehlte.
- Eigenes Betriebs-Repository: `qs setup` legt ein kleines GitHub-Repository an, das Quarterstack veröffentlicht und neue Versionen als Pull Request vorschlägt. Die Orte wählst du einzeln, keiner ist vorausgewählt. Backend: eigener Server über SSH, Vercel, jedes andere System per Skript. Web-App: zusammen mit dem Backend, SFTP, FTPS, GitHub Pages, Skript. Neue Befehle `qs deploy`, `qs update` und `qs jobs`. Es ersetzt das frühere Vercel-Ziel des Assistenten.
- Datenbank: eine Compose-Datei für PostgreSQL auf einem eigenen Server, ein Hinweis bei unverschlüsseltem Link, Hilfe bei Anbieter-Zertifikaten.
- Die Web-App läuft unter jeder Adresse, die den Server erreicht, nicht nur unter der eingetragenen (zum Beispiel localhost und die Adresse im Netzwerk).
- GitHub direkt auf der GitHub-Seite verbinden: Werte kopieren, Client-ID und Secret einfügen, fertig.
- Der Assistent im Browser hat drei Schritte: Setup-Code, Adresse und Datenbank, GitHub. Alles andere richtest du dort ein, wo du es brauchst.
- Widgets und Seiten, hinter denen noch nichts steckt, haben einen Knopf *Einrichten*.
- *Neues Projekt …* direkt beim Erfassen.
- Skills liegen in einem GitHub-Repository von dir. Der Skill-Manager beginnt damit, eins zu wählen oder anzulegen; jede Änderung ist ein Commit, Änderungen auf GitHub werden übernommen. Vorhandene Skills werden hineinkopiert.
- GitHub-Daten, die älter als zehn Minuten sind, werden beim Ansehen geholt.

### Sicherheit

Was nach einem Update auffallen kann:

- Das erste Konto braucht den `Setup-Code` (Log, Assistent oder `qs user first-code`).
- Eine externe Anmeldung wird nur mit einem bestehenden Konto verknüpft, wenn dessen Adresse auch hier bestätigt ist; ein Passwort-Reset bestätigt sie. Bereits vorhandene Admin-Konten gelten als bestätigt.
- Einstellungen und neue Zugriffstoken fragen nach zehn Minuten erneut nach dem Passwort. `QS_PLUGINS` und `REVIEW_CLAUDE_BIN` lassen sich nur in der Datei oder Umgebung setzen.
- Ein neues oder zurückgesetztes Passwort widerruft alle Zugriffstoken.
- Nur Admins können Claude-Reviews starten.
- `TRUST_PROXY=true` bedeutet jetzt genau einen Proxy; bei mehreren gib die Anzahl oder die Adressen an.
- `qs setup` setzt die Variablen bei Vercel nur noch für Production. Entferne die, die eine frühere Version für Previews gesetzt hat.
- Bei API-Pfaden zählt Groß- und Kleinschreibung, und Formular-Posts werden nicht gelesen.

Ebenfalls behoben: Zugriffstoken erreichten mit anderer Schreibweise des Pfads Routen, die nur für Sitzungen gedacht sind; Reviews konnten Dateien außerhalb des Checkouts lesen und Tokens posten; Offline-Daten und Push-Nachrichten einer Person waren für die nächste am selben Gerät sichtbar; gespeicherte Cloud-Zugangsdaten konnten an eine neue Adresse gehen; Webhooks liefen für Personen weiter, die den Zugriff auf ein privates Repository verloren hatten; fremde Websites konnten An- und Abmeldungen auslösen; Projekte konnten auf Bereiche anderer Personen verweisen; langsame reguläre Ausdrücke in Review-Regeln, Skills und Lesezeichen; beim Lesen von Seiten werden mehr IPv6-Bereiche abgelehnt; Passwortraten innerhalb einer Sitzung ist begrenzt; die Antwortzeit beim Passwort-Reset verrät nichts über Konten. GitHub Actions und die Claude-Code-Version des Runner-Images sind fest angegeben.

### Neu

- **Einrichtung:** Setup-Modus mit Einmalcode, Assistent im Browser und `qs setup` im Terminal; Ziele eigener Server, andere Plattformen und Vercel; Datenbanken SQLite, PostgreSQL und Neon; eine Konfigurationsdatei (`quarterstack.env`) mit `_FILE`-Secrets und Prüfung jedes Schlüssels.
- **Anmeldung:** E-Mail und Passwort, OpenID Connect, GitHub; Sitzungen, CSRF-Schutz, Zugriffstoken für die Kommandozeile, Sperre bei Anmeldefehlern.
- **Arbeit:** Bereiche, Projekte, Aufgaben, Markdown-Notizen mit `[[Links]]`, Tags, Inbox, Lesezeichen, Suche; Teilen vom Handy.
- **GitHub:** mehrere Konten und Organisationen, Repository-Auswahl, Pull Requests und Issues, Webhooks, Issue zu Aufgabe.
- **Releases:** Versionsvorschlag aus Conventional Commits, Notes von GitHub, Entwurf oder Veröffentlichung mit Sicherheitsprüfungen.
- **Claude-Reviews:** Regeln je Repository und Branch, eigene Skills als Review-Anweisung, Claude nur lesend im Wegwerf-Container oder lokal, Posten auf deinen Klick.
- **Skills-Manager:** Claude-Skill-Format, Versionen, ZIP-Import und -Export, `qs skills`.
- **Cloud-Verbrauch:** Konten mit verschlüsselten Zugangsdaten, Anbieter-Plugins, Warnungen bei 80 % und 95 %.
- **Benachrichtigungen:** Posteingang, E-Mail (SMTP, Resend, Postmark), Push an Browser und Handys, Tagesüberblick.
- **Betrieb:** Einstellungsseite für Admins, `qs db export` und `qs db import` (auch SQLite zu PostgreSQL), `qs demo`, Sicherheits-Header und Content-Security-Policy, Container-Images bei Versions-Tags.
- **Sprachen:** Web-Oberfläche auf Englisch (Hauptsprache) und Deutsch, je Browser umschaltbar.
- **Behoben:** Das Serverless-Backend (Vercel) stürzte seit Einführung von Web Push beim Start ab.
- **Dokumentation** auf Deutsch und Englisch zu jeder Funktion und jedem Konfigurationsschlüssel.

### Bekannte Grenzen

- Mehrere geplante Funktionen fehlen, siehe [Funktionsstand](https://github.com/emeinardus/quarterstack-docs/blob/main/content/de/status.md).
- Echte Push-Zustellung an Google, Mozilla und Apple, eine echte GitHub-OAuth-App und echte Claude-Läufe wurden nur mit Platzhaltern in Tests geprüft; probiere sie zuerst auf deiner Instanz aus.
- Anbieterspezifische Cloud-Plugins sind nicht dabei; das JSON-Endpunkt-Plugin und manuelle Konten schon.
- Es wird `zod` 3 genutzt; eine Meldung zur 4.x-Linie steht in der [Sicherheits-Doku](https://github.com/emeinardus/quarterstack-docs/blob/main/content/de/security.md).
