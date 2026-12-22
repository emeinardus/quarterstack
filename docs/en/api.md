# HTTP API (v1)

All paths start with `/api/v1`. Errors use `application/problem+json` (RFC 9457) with `type`, `title`, `status`, `detail` and, for validation, `errors[]` (`field`, `message`). Changing requests need the `X-CSRF-Token` header (see [Security](security.md)). Bodies are JSON; paths are case-sensitive.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /meta` | public | version, setup mode, features, drivers |
| `GET /auth/status` | public | signed in?, sign-up open?, `firstAccount` (nobody has an account yet), enabled sign-in methods, current user, CSRF token |
| `POST /auth/register` | public | `{email, name, password, timezone?, setupCode?}`; when sign-up is open. The first account needs `setupCode` |
| `POST /auth/login` | public | `{email, password}` |
| `POST /auth/logout` | public | ends the session |
| `GET /auth/{oidc\|github}/start?redirect=&code=` | public | starts external sign-in; `code` is the setup code, for the first account only; `redirect` must be an allowed web app origin |
| `GET /auth/{oidc\|github}/callback` | public | provider callback; returns to the web app with `?login=ok` or `?login_error=` |
| `GET /me` | signed in | current user |
| `POST /me/confirm` | **browser session** | `{password}`; marks the session as confirmed for ten minutes. Changing settings, restarting, connection tests and new access tokens answer `403` with the title `Confirmation required` when it is not |
| `GET /me/export?language=` | **browser session** | everything of the signed-in person as a zip, without secrets |
| `GET /me/sessions`, `DELETE /me/sessions/{id}` | signed in | list and end sessions |
| `GET /projects?status=&area=&limit=&cursor=` | signed in | list projects (paged) |
| `POST /projects`, `GET/PATCH/DELETE /projects/{id}` | signed in | create, read, change, delete |
| `GET /areas`, `POST /areas`, `PATCH /areas/{id}` | signed in | list, create, rename areas |
| `GET /tasks?project=&status=&priority=&due_before=&limit=&cursor=` | signed in | list tasks (paged); `status` and `priority` take comma-separated values, unknown values are ignored |
| `POST /tasks`, `GET/PATCH/DELETE /tasks/{id}` | signed in | create, read, change, delete a task |
| `GET /notes?project=&tag=&daily=&limit=&cursor=` | signed in | list notes (paged); `tag` filters by a tag; `daily=only` or `exclude` selects or hides daily notes |
| `GET /notes/tags` | signed in | all tags with counts: `{ "items": [{tag, count}] }` |
| `GET /notes/daily/{YYYY-MM-DD}` | signed in | the note of a day; created on first use |
| `GET /notes/by-title?title=` | signed in | the note with that title (case and spacing ignored), 404 if none |
| `GET /notes/{id}/links` | signed in | `{ outgoing: [{title, noteId|null}], backlinks: [{id, title}] }` |
| `GET /inbox?handled=&limit=` | signed in | open entries (`handled=true`: sorted ones); answer `{ items, open }` |
| `POST /inbox` | signed in | capture `{ text, kind?, url? }` |
| `POST /inbox/{id}/note`, `/task`, `/bookmark` | signed in | turn an entry into a note (`title?`, `projectId?`), a task (`projectId`, `title?`) or a bookmark; answers `201` with the result |
| `POST /inbox/{id}/archive`, `DELETE /inbox/{id}` | signed in | archive or delete an entry (`204`) |
| `GET/POST /bookmarks`, `PATCH/DELETE /bookmarks/{id}`, `POST /bookmarks/{id}/refresh` | signed in | list (paged), save `{ url, title?, description? }`, change title and description, delete, read the page again |
| `POST /notes`, `GET/PATCH/DELETE /notes/{id}` | signed in | create, read, change, delete a note |
| `GET /search?q=&kind=&limit=` | signed in | search projects, tasks and notes; `kind` is a comma-separated list of `project`, `task`, `note`, `bookmark`, `inbox`; answer `{ "items": [{kind, id, title, snippet}] }` |
| `GET /github` | signed in | `{configured, mode, scopes, connections[]}`; connections show login, permissions, `expired`, never the token |
| `GET /github/connect?redirect=` | signed in | browser navigation: sends the person to GitHub; returns to the web app with `?github=connected` or `?github_error=` |
| `DELETE /github/connections/{id}` | signed in | disconnect; deletes the token and the repositories chosen through it |
| `GET /github/connections/{id}/available` | signed in | repositories the account can see (up to 1,000, `truncated`), with `trackedId` when selected |
| `GET /github/repositories?project=&connection=` | signed in | selected repositories |
| `POST /github/repositories` | signed in | `{connectionId, fullNames[]}` (at most 50, each `owner/name`, checked against GitHub); already selected ones are kept |
| `PATCH /github/repositories/{id}` | signed in | `{projectId}` assign to a project or `null` to detach |
| `POST /github/projects` | signed in | `{repositoryIds[], areaId?}`; makes a project out of each repository that has none, and returns the repositories |
| `DELETE /github/repositories/{id}` | signed in | stop tracking |
| `POST /github/repositories/{id}/sync` | signed in | fetch pull requests and issues of one repository; returns `{repositoryId, fullName, pullRequests, issues, truncated, syncedAt}`; failures are `409` (token or repository) or `502` and are saved as `syncError` |
| `GET /github/pull-requests?repo=&project=&state=&limit=` | signed in | copied pull requests, newest first; `state` is a comma list of `open`, `closed`, `merged`; `limit` at most 500 |
| `GET /github/issues?repo=&project=&state=&limit=` | signed in | copied issues, same filters; `state` is `open` and/or `closed` |
| `GET /skills?project=` | signed in or token | your skills (`{items}`), optionally those assigned to a project |
| `POST /skills` | signed in or token | `{name, description}` creates a template skill; `{files: [{path, content \| contentBase64}]}` creates from files; `409` if the name exists |
| `POST /skills/validate` | signed in or token | `{files}` → `{name, description, issues}`; saves nothing |
| `POST /skills/push` | signed in or token | `{files, replace?}` creates the skill or adds a version (`replace` default `true`); `{skill, created, changed, issues}` |
| `POST /skills/import?replace=` | signed in or token | body is the ZIP (`application/zip`, up to 12 MB); same answer as push |
| `GET /skills/{id}?version=` | signed in or token | `{skill, files: [{path, size, text}], issues}` |
| `GET /skills/{id}/file?path=&version=` | signed in or token | `{path, size, text, base64}`; `text` is `null` for binary files |
| `PATCH /skills/{id}` | signed in or token | `{put: [{path, content \| contentBase64}], remove: [path], label?}` → new version if something differs |
| `POST /skills/{id}/duplicate`, `DELETE /skills/{id}` | signed in or token | copy under a new name `{name}`; delete with all versions |
| `GET /skills/{id}/versions`, `/compare?from=&to=`, `/diff?path=&from=&to=` | signed in or token | version list, file changes, line differences |
| `POST /skills/{id}/restore` | signed in or token | `{version}` → copies it as a new current version |
| `GET /skills/{id}/bundle?version=` | signed in or token | all files at once (`encoding` utf8 or base64), used by `qd skills pull` |
| `GET /skills/{id}/export?version=` | signed in or token | ZIP download |
| `PUT /skills/{id}/projects` | signed in or token | `{projectIds}` assign to projects |
| `GET /tokens`, `POST /tokens`, `DELETE /tokens/{id}` | **browser session only** | access tokens: create `{name, scope: "skills"\|"full", expiresInDays?}` → `201 {token, meta}` (token shown once); list never contains the token |
| `GET /settings`, `PUT /settings {set?, clear?}`, `POST /settings/restart` | **browser session, admin only** | configuration: list keys (secrets only as set or not), change keys after a whole-file check, restart when `QD_SUPERVISED=1` ([settings](settings.md)) |
| `GET /releases/overview?connection=&org=&pending=true` | signed in | status of up to 40 tracked repositories (a few read at a time): `{items: [status], truncated}`; a repository that fails has `error` set instead of failing the call; `pending=true` leaves out those without new commits |
| `GET /releases/repos/{id}` | signed in | `{latest, drafts, recent, commitsSince, commitsTruncated, commits: [{sha, subject}], suggestion: {version, bump, counts, reason}, …}` for one tracked repository |
| `POST /releases/repos/{id}/notes` | signed in | `{tagName, targetCommitish?, previousTagName?}` → `{name, body}` from GitHub's generate-notes; the previous release is used when `previousTagName` is empty |
| `POST /releases/repos/{id}` | signed in | `{tagName, targetCommitish?, name?, body?, draft? (default true), prerelease?, makeLatest?}` creates a release; `201` with it. Needs `Idempotency-Key` when `draft` is `false`. `409` if the tag is taken, `422` for an unknown branch or invalid names, `403` without write access on GitHub |
| `POST /releases/repos/{id}/releases/{releaseId}/publish` | signed in | `{makeLatest?}` publishes a draft; needs `Idempotency-Key`; a repeat with the same key answers `200` with `Idempotent-Replayed: true` |
| `GET /reviews/runner` | signed in | `{kind: off\|docker\|local, ready, detail, version, pausedUntil, queued, running, mayStart}`; `mayStart` is true for admins; `pausedUntil` is set while Claude's usage limit is reached |
| `GET /reviews/rules`, `POST /reviews/rules` | signed in | rules `{id, name, repoPattern, basePattern, skillId, active, autoPost, requestChanges}`; create takes all fields except `id` (`201`); `422` for invalid patterns or an unknown skill |
| `PATCH /reviews/rules/{id}`, `DELETE /reviews/rules/{id}` | signed in | change any of the fields; delete (`204`; finished reviews stay) |
| `GET /reviews/candidates` | signed in | open pull requests: `{items: [{repositoryId, repoFullName, number, title, headSha, baseRef, rule: {id, name, autoPost}\|null, lastRun, outdated}]}` |
| `POST /reviews/runs` | admin | `{repositoryId, number, ruleId?}` starts a review of the pull request at its current commit. Needs `Idempotency-Key`. `202 {run, reused}` for a new one; `200` when a review of that commit exists (`reused: true`) or the key was used before (`Idempotent-Replayed: true`). `409` while the runner is off or the pull request is closed |
| `GET /reviews/runs?repository=&number=&limit=` | signed in | reviews, newest first; `GET /reviews/runs/{id}` one review: `status` (`queued`, `running`, `done`, `failed`, `posting`, `posted`), `step`, `error`, `report: {summary, findings: [{path, line, severity, title, text}]}`, `postedUrl` |
| `GET /reviews/runs/{id}/markdown` | signed in | the report as Markdown |
| `POST /reviews/runs/{id}/post` | signed in | posts a finished review as one GitHub review; a posted review is not posted again; `409` if it is not finished, `403` without write access on GitHub |
| `GET /cloud/providers` | signed in | provider plugins and their fields: `{items: [{id, displayName, fields: [{key, label, secret, required, multiline?, help?}]}]}` |
| `GET /cloud/accounts` | signed in | your accounts with the latest numbers; secret credentials are never included (`credentials.<field>.set` only) |
| `POST /cloud/accounts` | signed in | `{provider, name, areaId?, credentials, limits?, periodStartDay?}`; the connection is tested first (`422` with the reason otherwise); `201` with the account |
| `PATCH /cloud/accounts/{id}` | signed in | `{name?, areaId?, credentials? (only changed fields, null removes), limits? ({key: number or null}), periodStartDay?, enabled?}` |
| `DELETE /cloud/accounts/{id}` | signed in | removes the account, its numbers and its stored credentials |
| `POST /cloud/accounts/{id}/sync` | signed in | fetches now; a failed fetch is shown in `error`, not as an HTTP error |
| `POST` or `GET /internal/usage/run` | `Authorization: Bearer <CRON_SECRET>` | fetches the accounts that are due; `{checked, synced, failed}`; `404` without `CRON_SECRET`, `401` for a wrong one |
| `GET /notifications?unread=&limit=` | signed in | inbox, newest first, `{items, unread}`; `unread=true` lists only unread; `limit` at most 200 |
| `POST /notifications/read` | signed in | body `{ids: [...]}` marks those read, `{}` marks all; answers `{unread}` |
| `GET /notifications/preferences` | signed in | `{mailDriver, mailSends, language, push: {enabled, publicKey?}, categories: [{category, app, email, push}]}` |
| `PATCH /notifications/preferences` | signed in | body `{category, channel: "app"\|"email"\|"push", enabled}`; answers like the GET |
| `POST /notifications/test-email` | signed in | sends a test mail to your own address; `{sent}` is `false` with `MAIL_DRIVER=log`; `502` with the reason when sending fails |
| `GET /notifications/push` | signed in | `{enabled, publicKey?, subscriptions: [{id, userAgent, createdAt, lastSuccessAt, failures, fingerprint}]}`; the address and keys of a device are never returned |
| `POST /notifications/push/subscriptions` | signed in | the browser's subscription `{endpoint, keys: {p256dh, auth}, userAgent?}`; `201` with the device; `422` for an address of a service that is not allowed or bad keys; `409` when push is off or you have 10 devices; the same address again replaces the keys |
| `DELETE /notifications/push/subscriptions/{id}` | signed in | removes one of your devices (`204`; also when it does not exist) |
| `POST /notifications/push/test` | signed in | sends a test message to all your devices, `{devices, sent}`; `409` without devices or when push is off |
| `GET /notifications/deliveries?limit=` | signed in | the last e-mail attempts: `{items: [{status, error, title, createdAt}]}` |
| `GET /digest` | signed in | the digest settings `{enabled, time, timezone, weekdays, scheduler, catchUpMinutes, mailSends}`; `scheduler` is `internal`, `external` (cron with `CRON_SECRET`) or `off` |
| `PUT /digest` | signed in | body `{enabled, time: "HH:MM", timezone: "Europe/Berlin", weekdays: [1..7]}` (1 = Monday); `422` for an unknown time zone or time, or no weekday |
| `GET /reports/standup/days?days=&before=&refresh=` | signed in | `{today, days: [{date, entries, complete, savedAt}]}`, the newest day first; see [Standup](daily-work.md#standup) |
| `GET /digest/preview` | signed in | `{title, body, empty}`: what the digest would say now; nothing is sent |
| `POST` or `GET /internal/digest/run` | `Authorization: Bearer <CRON_SECRET>` | sends the digests that are due; answers `{checked, due, notified, empty, failed}`; `404` without `CRON_SECRET`, `401` for a wrong one |
| `POST /webhooks/github` | GitHub's signature | receives GitHub webhooks (`ping`, `pull_request`, `issues`, `repository`); `X-Hub-Signature-256` must match `GITHUB_WEBHOOK_SECRET`; answers `200 {event, matched}` or `{event, ignored}`, `401` for a bad signature, `404` when no secret is set, `422` for a malformed payload |
| `POST /github/issues/{id}/task` | signed in | creates a task from the issue (`201`, `{task, created: true}`); if one exists already `200` and `created: false`; `422` when the repository has no project |
| `POST /setup/unlock`, `/setup/test/db`, `/setup/complete` | setup mode only | wizard (header `X-Setup-Token`) |

Outside `/api/v1`: `GET /healthz` (process alive), `GET /readyz` (database reachable), `GET /config.json` (web app runtime config).

## The contract and other backends

[`contract/openapi.json`](../../contract/openapi.json) is the OpenAPI 3.1 description of this API. It is generated from the code (`node scripts/openapi.mjs`; a test fails when it is out of date): paths from the controllers, request bodies from the schemas they validate with, answers from their types. Redirects, file downloads and uploads are listed without a schema.

The web app needs nothing but this API, so another backend can take its place. To check one:

```sh
QD_PASSWORD=… qd conformance https://backend.example.org/api --email check@example.org
```

It signs in with e-mail and password and checks answers, status codes and errors of: meta, sign-in, areas, projects, tasks, dashboard, notes, search, inbox and access tokens. It creates data (one area stays behind, the API cannot delete areas), so use a test instance. It does **not** yet cover GitHub, releases, reviews, cloud usage, digest, notifications, bookmarks, skills beyond listing, account changes or settings.
