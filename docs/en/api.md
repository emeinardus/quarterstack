# HTTP API (v1)

All paths start with `/api/v1`. Errors use `application/problem+json` (RFC 9457) with `type`, `title`, `status`, `detail` and, for validation, `errors[]` (`field`, `message`). Changing requests need the `X-CSRF-Token` header (see [Security](security.md)).

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /meta` | public | version, setup mode, features, drivers |
| `GET /auth/status` | public | signed in?, sign-up open?, enabled sign-in methods, current user, CSRF token |
| `POST /auth/register` | public | `{email, name, password, timezone?}`; when sign-up is open |
| `POST /auth/login` | public | `{email, password}` |
| `POST /auth/logout` | public | ends the session |
| `GET /auth/{oidc\|github}/start?redirect=` | public | starts external sign-in; `redirect` must be an allowed web app origin |
| `GET /auth/{oidc\|github}/callback` | public | provider callback; returns to the web app with `?login=ok` or `?login_error=` |
| `GET /me` | signed in | current user |
| `GET /me/sessions`, `DELETE /me/sessions/{id}` | signed in | list and end sessions |
| `GET /projects?status=&area=&limit=&cursor=` | signed in | list projects (paged) |
| `POST /projects`, `GET/PATCH/DELETE /projects/{id}` | signed in | create, read, change, delete |
| `GET /areas`, `POST /areas`, `PATCH /areas/{id}` | signed in | list, create, rename areas |
| `GET /tasks?project=&status=&priority=&due_before=&limit=&cursor=` | signed in | list tasks (paged); `status` and `priority` take comma-separated values, unknown values are ignored |
| `POST /tasks`, `GET/PATCH/DELETE /tasks/{id}` | signed in | create, read, change, delete a task |
| `GET /notes?project=&limit=&cursor=` | signed in | list notes (paged) |
| `POST /notes`, `GET/PATCH/DELETE /notes/{id}` | signed in | create, read, change, delete a note |
| `GET /search?q=&kind=&limit=` | signed in | search projects, tasks and notes; `kind` is a comma-separated list of `project`, `task`, `note`; answer `{ "items": [{kind, id, title, snippet}] }` |
| `POST /setup/unlock`, `/setup/test/db`, `/setup/complete` | setup mode only | wizard (header `X-Setup-Token`) |

Outside `/api/v1`: `GET /healthz` (process alive), `GET /readyz` (database reachable), `GET /config.json` (web app runtime config).
