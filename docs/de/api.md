# HTTP-API (v1)

Alle Pfade beginnen mit `/api/v1`. Fehler kommen als `application/problem+json` (RFC 9457) mit `type`, `title`, `status`, `detail` und bei Validierung `errors[]` (`field`, `message`). Ändernde Anfragen brauchen den Header `X-CSRF-Token` (siehe [Sicherheit](security.md)). Bodys sind JSON; bei Pfaden zählt Groß- und Kleinschreibung.

| Methode und Pfad | Zugriff | Zweck |
| --- | --- | --- |
| `GET /meta` | öffentlich | Version, Setup-Modus, Funktionen, Treiber |
| `GET /auth/status` | öffentlich | angemeldet?, Registrierung offen?, `firstAccount` (es gibt noch kein Konto), aktive Anmeldemethoden, aktuelle Person, CSRF-Token |
| `POST /auth/register` | öffentlich | `{email, name, password, timezone?, setupCode?}`; wenn Registrierung offen. Das erste Konto braucht `setupCode` |
| `POST /auth/login` | öffentlich | `{email, password}` |
| `POST /auth/logout` | öffentlich | beendet die Sitzung |
| `GET /auth/{oidc\|github}/start?redirect=&code=` | öffentlich | startet die externe Anmeldung; `code` ist der Setup-Code, nur für das erste Konto; `redirect` muss eine erlaubte Adresse der Web-App sein |
| `GET /auth/{oidc\|github}/callback` | öffentlich | Rücksprung vom Anbieter; zurück zur Web-App mit `?login=ok` oder `?login_error=` |
| `GET /me` | angemeldet | aktuelle Person |
| `POST /me/confirm` | **Browser-Sitzung** | `{password}`; bestätigt die Sitzung für zehn Minuten. Einstellungen ändern, Neustart, Verbindungstests und neue Zugriffstoken antworten sonst mit `403` und dem Titel `Confirmation required` |
| `GET /me/export?language=` | **Browser-Sitzung** | alles der angemeldeten Person als ZIP, ohne Geheimnisse |
| `GET /me/sessions`, `DELETE /me/sessions/{id}` | angemeldet | Sitzungen auflisten und beenden |
| `GET /projects?status=&area=&limit=&cursor=` | angemeldet | Projekte auflisten (geblättert) |
| `POST /projects`, `GET/PATCH/DELETE /projects/{id}` | angemeldet | anlegen, lesen, ändern, löschen |
| `GET /areas`, `POST /areas`, `PATCH /areas/{id}` | angemeldet | Bereiche auflisten, anlegen, umbenennen |
| `GET /tasks?project=&status=&priority=&due_before=&limit=&cursor=` | angemeldet | Aufgaben auflisten (geblättert); `status` und `priority` nehmen kommagetrennte Werte, unbekannte Werte werden ignoriert |
| `POST /tasks`, `GET/PATCH/DELETE /tasks/{id}` | angemeldet | Aufgabe anlegen, lesen, ändern, löschen |
| `GET /notes?project=&tag=&daily=&limit=&cursor=` | angemeldet | Notizen auflisten (geblättert); `tag` filtert nach einem Tag; `daily=only` oder `exclude` wählt Tagesnotizen aus oder blendet sie aus |
| `GET /notes/tags` | angemeldet | alle Tags mit Anzahl: `{ "items": [{tag, count}] }` |
| `GET /notes/daily/{JJJJ-MM-TT}` | angemeldet | die Notiz eines Tages; wird beim ersten Mal angelegt |
| `GET /notes/by-title?title=` | angemeldet | die Notiz mit diesem Titel (Groß-/Kleinschreibung und Leerzeichen egal), 404 wenn es keine gibt |
| `GET /notes/{id}/links` | angemeldet | `{ outgoing: [{title, noteId|null}], backlinks: [{id, title}] }` |
| `GET /inbox?handled=&limit=` | angemeldet | offene Einträge (`handled=true`: sortierte); Antwort `{ items, open }` |
| `POST /inbox` | angemeldet | erfassen `{ text, kind?, url? }` |
| `POST /inbox/{id}/note`, `/task`, `/bookmark` | angemeldet | Eintrag zu Notiz (`title?`, `projectId?`), Aufgabe (`projectId`, `title?`) oder Lesezeichen machen; Antwort `201` mit dem Ergebnis |
| `POST /inbox/{id}/archive`, `DELETE /inbox/{id}` | angemeldet | Eintrag archivieren oder löschen (`204`) |
| `GET/POST /bookmarks`, `PATCH/DELETE /bookmarks/{id}`, `POST /bookmarks/{id}/refresh` | angemeldet | auflisten (geblättert), speichern `{ url, title?, description? }`, Titel und Beschreibung ändern, löschen, Seite neu lesen |
| `POST /notes`, `GET/PATCH/DELETE /notes/{id}` | angemeldet | Notiz anlegen, lesen, ändern, löschen |
| `GET /search?q=&kind=&limit=` | angemeldet | Projekte, Aufgaben und Notizen durchsuchen; `kind` ist eine kommagetrennte Liste aus `project`, `task`, `note`, `bookmark`, `inbox`; Antwort `{ "items": [{kind, id, title, snippet}] }` |
| `GET /github` | angemeldet | `{configured, mode, scopes, connections[]}`; Verbindungen zeigen Login, Rechte, `expired`, nie das Token |
| `GET /github/connect?redirect=` | angemeldet | Browser-Navigation: schickt zu GitHub; Rücksprung zur Web-App mit `?github=connected` oder `?github_error=` |
| `DELETE /github/connections/{id}` | angemeldet | trennen; löscht das Token und die darüber gewählten Repositories |
| `GET /github/connections/{id}/available` | angemeldet | Repositories, die das Konto sehen kann (bis 1.000, `truncated`), mit `trackedId`, wenn ausgewählt |
| `GET /github/repositories?project=&connection=` | angemeldet | ausgewählte Repositories |
| `POST /github/repositories` | angemeldet | `{connectionId, fullNames[]}` (höchstens 50, je `owner/name`, bei GitHub geprüft); bereits gewählte bleiben |
| `PATCH /github/repositories/{id}` | angemeldet | `{projectId}` einem Projekt zuordnen oder `null` zum Lösen |
| `POST /github/projects` | angemeldet | `{repositoryIds[], areaId?}`; macht aus jedem Repository ohne Projekt eins und liefert die Repositories |
| `DELETE /github/repositories/{id}` | angemeldet | nicht mehr verfolgen |
| `POST /github/repositories/{id}/sync` | angemeldet | holt Pull Requests und Issues eines Repositories; Antwort `{repositoryId, fullName, pullRequests, issues, truncated, syncedAt}`; Fehler sind `409` (Token oder Repository) oder `502` und werden als `syncError` gespeichert |
| `GET /github/pull-requests?repo=&project=&state=&limit=` | angemeldet | kopierte Pull Requests, neueste zuerst; `state` ist eine Kommaliste aus `open`, `closed`, `merged`; `limit` höchstens 500 |
| `GET /github/issues?repo=&project=&state=&limit=` | angemeldet | kopierte Issues, gleiche Filter; `state` ist `open` und/oder `closed` |
| `GET /skills?project=` | angemeldet oder Token | deine Skills (`{items}`), optional die einem Projekt zugeordneten |
| `POST /skills` | angemeldet oder Token | `{name, description}` legt einen Vorlagen-Skill an; `{files: [{path, content \| contentBase64}]}` legt aus Dateien an; `409`, wenn der Name existiert |
| `POST /skills/validate` | angemeldet oder Token | `{files}` → `{name, description, issues}`; speichert nichts |
| `POST /skills/push` | angemeldet oder Token | `{files, replace?}` legt den Skill an oder fügt eine Version hinzu (`replace` Standard `true`); `{skill, created, changed, issues}` |
| `POST /skills/import?replace=` | angemeldet oder Token | Body ist das ZIP (`application/zip`, bis 12 MB); Antwort wie push |
| `GET /skills/{id}?version=` | angemeldet oder Token | `{skill, files: [{path, size, text}], issues}` |
| `GET /skills/{id}/file?path=&version=` | angemeldet oder Token | `{path, size, text, base64}`; `text` ist bei Binärdateien `null` |
| `PATCH /skills/{id}` | angemeldet oder Token | `{put: [{path, content \| contentBase64}], remove: [path], label?}` → neue Version, wenn etwas abweicht |
| `POST /skills/{id}/duplicate`, `DELETE /skills/{id}` | angemeldet oder Token | Kopie unter neuem Namen `{name}`; Löschen samt allen Versionen |
| `GET /skills/{id}/versions`, `/compare?from=&to=`, `/diff?path=&from=&to=` | angemeldet oder Token | Versionsliste, Dateiänderungen, Zeilenunterschiede |
| `POST /skills/{id}/restore` | angemeldet oder Token | `{version}` → kopiert sie als neue aktuelle Version |
| `GET /skills/{id}/bundle?version=` | angemeldet oder Token | alle Dateien auf einmal (`encoding` utf8 oder base64), von `qd skills pull` genutzt |
| `GET /skills/{id}/export?version=` | angemeldet oder Token | ZIP-Download |
| `PUT /skills/{id}/projects` | angemeldet oder Token | `{projectIds}` Projekten zuordnen |
| `GET /tokens`, `POST /tokens`, `DELETE /tokens/{id}` | **nur Browser-Sitzung** | Zugriffstoken: anlegen `{name, scope: "skills"\|"full", expiresInDays?}` → `201 {token, meta}` (Token einmal sichtbar); die Liste enthält nie das Token |
| `GET /settings`, `PUT /settings {set?, clear?}`, `POST /settings/restart` | **nur Browser-Sitzung, nur Admin** | Konfiguration: Schlüssel auflisten (Secrets nur als gesetzt oder nicht), nach Prüfung der ganzen Datei ändern, Neustart bei `QD_SUPERVISED=1` ([Einstellungen](settings.md)) |
| `GET /releases/overview?connection=&org=&pending=true` | angemeldet | Status von bis zu 40 beobachteten Repositories (einige gleichzeitig gelesen): `{items: [Status], truncated}`; ein Repository, das scheitert, hat `error` gesetzt, statt den Aufruf scheitern zu lassen; `pending=true` lässt die ohne neue Commits weg |
| `GET /releases/repos/{id}` | angemeldet | `{latest, drafts, recent, commitsSince, commitsTruncated, commits: [{sha, subject}], suggestion: {version, bump, counts, reason}, …}` für ein beobachtetes Repository |
| `POST /releases/repos/{id}/notes` | angemeldet | `{tagName, targetCommitish?, previousTagName?}` → `{name, body}` aus GitHubs generate-notes; ohne `previousTagName` dient das vorige Release als Grundlage |
| `POST /releases/repos/{id}` | angemeldet | `{tagName, targetCommitish?, name?, body?, draft? (Standard true), prerelease?, makeLatest?}` legt ein Release an; `201` mit dem Release. Braucht `Idempotency-Key`, wenn `draft` `false` ist. `409` bei vergebenem Tag, `422` bei unbekanntem Branch oder ungültigen Namen, `403` ohne Schreibrechte auf GitHub |
| `POST /releases/repos/{id}/releases/{releaseId}/publish` | angemeldet | `{makeLatest?}` veröffentlicht einen Entwurf; braucht `Idempotency-Key`; eine Wiederholung mit demselben Schlüssel antwortet `200` mit `Idempotent-Replayed: true` |
| `GET /reviews/runner` | angemeldet | `{kind: off\|docker\|local, ready, detail, version, pausedUntil, queued, running, mayStart}`; `mayStart` ist für Admins wahr; `pausedUntil` ist gesetzt, solange das Claude-Nutzungslimit erreicht ist |
| `GET /reviews/rules`, `POST /reviews/rules` | angemeldet | Regeln `{id, name, repoPattern, basePattern, skillId, active, autoPost, requestChanges}`; Anlegen nimmt alle Felder außer `id` (`201`); `422` bei ungültigen Mustern oder unbekanntem Skill |
| `PATCH /reviews/rules/{id}`, `DELETE /reviews/rules/{id}` | angemeldet | beliebige Felder ändern; löschen (`204`; fertige Reviews bleiben) |
| `GET /reviews/candidates` | angemeldet | offene Pull Requests: `{items: [{repositoryId, repoFullName, number, title, headSha, baseRef, rule: {id, name, autoPost}\|null, lastRun, outdated}]}` |
| `POST /reviews/runs` | Admin | `{repositoryId, number, ruleId?}` startet eine Review des Pull Requests auf seinem aktuellen Commit. Braucht `Idempotency-Key`. `202 {run, reused}` bei einer neuen; `200`, wenn es für den Commit schon eine Review gibt (`reused: true`) oder der Schlüssel schon benutzt wurde (`Idempotent-Replayed: true`). `409`, solange der Runner aus ist oder der Pull Request geschlossen ist |
| `GET /reviews/runs?repository=&number=&limit=` | angemeldet | Reviews, neueste zuerst; `GET /reviews/runs/{id}` eine Review: `status` (`queued`, `running`, `done`, `failed`, `posting`, `posted`), `step`, `error`, `report: {summary, findings: [{path, line, severity, title, text}]}`, `postedUrl` |
| `GET /reviews/runs/{id}/markdown` | angemeldet | der Bericht als Markdown |
| `POST /reviews/runs/{id}/post` | angemeldet | postet eine fertige Review als eine GitHub-Review; eine gepostete wird nicht noch einmal gepostet; `409`, wenn sie nicht fertig ist, `403` ohne Schreibrecht bei GitHub |
| `GET /cloud/providers` | angemeldet | Anbieter-Plugins und ihre Felder: `{items: [{id, displayName, fields: [{key, label, secret, required, multiline?, help?}]}]}` |
| `GET /cloud/accounts` | angemeldet | deine Konten mit den letzten Zahlen; geheime Zugangsdaten sind nie enthalten (nur `credentials.<Feld>.set`) |
| `POST /cloud/accounts` | angemeldet | `{provider, name, areaId?, credentials, limits?, periodStartDay?}`; die Verbindung wird zuerst getestet (sonst `422` mit Grund); `201` mit dem Konto |
| `PATCH /cloud/accounts/{id}` | angemeldet | `{name?, areaId?, credentials? (nur geänderte Felder, null entfernt), limits? ({key: Zahl oder null}), periodStartDay?, enabled?}` |
| `DELETE /cloud/accounts/{id}` | angemeldet | entfernt Konto, Zahlen und gespeicherte Zugangsdaten |
| `POST /cloud/accounts/{id}/sync` | angemeldet | ruft sofort ab; ein fehlgeschlagener Abruf steht in `error`, nicht als HTTP-Fehler |
| `POST` oder `GET /internal/usage/run` | `Authorization: Bearer <CRON_SECRET>` | ruft fällige Konten ab; `{checked, synced, failed}`; `404` ohne `CRON_SECRET`, `401` bei falschem |
| `GET /notifications?unread=&limit=` | angemeldet | Posteingang, neueste zuerst, `{items, unread}`; `unread=true` nur Ungelesenes; `limit` höchstens 200 |
| `POST /notifications/read` | angemeldet | Body `{ids: [...]}` markiert diese als gelesen, `{}` alle; Antwort `{unread}` |
| `GET /notifications/preferences` | angemeldet | `{mailDriver, mailSends, language, push: {enabled, publicKey?}, categories: [{category, app, email, push}]}` |
| `PATCH /notifications/preferences` | angemeldet | Body `{category, channel: "app"\|"email"\|"push", enabled}`; Antwort wie beim GET |
| `POST /notifications/test-email` | angemeldet | schickt eine Testmail an die eigene Adresse; `{sent}` ist bei `MAIL_DRIVER=log` `false`; `502` mit Grund, wenn der Versand scheitert |
| `GET /notifications/push` | angemeldet | `{enabled, publicKey?, subscriptions: [{id, userAgent, createdAt, lastSuccessAt, failures, fingerprint}]}`; Adresse und Schlüssel eines Geräts werden nie zurückgegeben |
| `POST /notifications/push/subscriptions` | angemeldet | die Anmeldung des Browsers `{endpoint, keys: {p256dh, auth}, userAgent?}`; `201` mit dem Gerät; `422` bei der Adresse eines nicht erlaubten Dienstes oder falschen Schlüsseln; `409`, wenn Push aus ist oder du 10 Geräte hast; dieselbe Adresse noch einmal ersetzt die Schlüssel |
| `DELETE /notifications/push/subscriptions/{id}` | angemeldet | entfernt eines deiner Geräte (`204`; auch wenn es nicht existiert) |
| `POST /notifications/push/test` | angemeldet | schickt eine Testnachricht an alle deine Geräte, `{devices, sent}`; `409` ohne Geräte oder bei ausgeschaltetem Push |
| `GET /notifications/deliveries?limit=` | angemeldet | die letzten Mail-Versuche: `{items: [{status, error, title, createdAt}]}` |
| `GET /digest` | angemeldet | die Einstellungen des Tagesüberblicks `{enabled, time, timezone, weekdays, scheduler, catchUpMinutes, mailSends}`; `scheduler` ist `internal`, `external` (Cron mit `CRON_SECRET`) oder `off` |
| `PUT /digest` | angemeldet | Body `{enabled, time: "HH:MM", timezone: "Europe/Berlin", weekdays: [1..7]}` (1 = Montag); `422` bei unbekannter Zeitzone oder Uhrzeit oder ohne Wochentag |
| `GET /reports/standup/days?days=&before=&refresh=` | angemeldet | `{today, days: [{date, entries, complete, savedAt}]}`, der neueste Tag zuerst; siehe [Standup](daily-work.md#standup) |
| `GET /digest/preview` | angemeldet | `{title, body, empty}`: was der Tagesüberblick jetzt sagen würde; es wird nichts gesendet |
| `POST` oder `GET /internal/digest/run` | `Authorization: Bearer <CRON_SECRET>` | sendet die fälligen Tagesüberblicke; Antwort `{checked, due, notified, empty, failed}`; `404` ohne `CRON_SECRET`, `401` bei falschem |
| `POST /webhooks/github` | GitHub-Signatur | nimmt GitHub-Webhooks entgegen (`ping`, `pull_request`, `issues`, `repository`); `X-Hub-Signature-256` muss zu `GITHUB_WEBHOOK_SECRET` passen; Antwort `200 {event, matched}` oder `{event, ignored}`, `401` bei falscher Signatur, `404` ohne Secret, `422` bei fehlerhaftem Inhalt |
| `POST /github/issues/{id}/task` | angemeldet | legt aus dem Issue eine Aufgabe an (`201`, `{task, created: true}`); gibt es schon eine `200` und `created: false`; `422`, wenn das Repository kein Projekt hat |
| `POST /setup/unlock`, `/setup/test/db`, `/setup/complete` | nur Setup-Modus | Assistent (Header `X-Setup-Token`) |

Außerhalb von `/api/v1`: `GET /healthz` (Prozess läuft), `GET /readyz` (Datenbank erreichbar), `GET /config.json` (Laufzeit-Konfiguration der Web-App).

## Der Vertrag und andere Backends

[`contract/openapi.json`](../../contract/openapi.json) beschreibt diese API als OpenAPI 3.1. Die Datei wird aus dem Code erzeugt (`node scripts/openapi.mjs`; ein Test schlägt fehl, wenn sie veraltet ist): Pfade aus den Controllern, Anfragen aus den Schemas, mit denen geprüft wird, Antworten aus deren Typen. Weiterleitungen, Downloads und Uploads stehen ohne Schema darin.

Die Web-App braucht nichts außer dieser API, ein anderes Backend kann also an ihre Stelle treten. So prüfst du eines:

```sh
QD_PASSWORD=… qd conformance https://backend.example.org/api --email check@example.org
```

Der Lauf meldet sich mit E-Mail und Passwort an und prüft Antworten, Statuscodes und Fehler von: Meta, Anmeldung, Bereiche, Projekte, Aufgaben, Übersicht, Notizen, Suche, Inbox und Zugriffstoken. Er legt Daten an (ein Bereich bleibt zurück, die API kann Bereiche nicht löschen), also eine Testinstanz verwenden. **Noch nicht** abgedeckt: GitHub, Releases, Reviews, Cloud-Verbrauch, Digest, Benachrichtigungen, Lesezeichen, Skills außer der Liste, Konto-Änderungen und Einstellungen.
