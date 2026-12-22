# Settings page

**More → Settings** (`/settings`) changes the configuration of the instance in the browser. It is for the **admin** role only (the first person to sign up); access tokens cannot use it.

## What you can do

- See every configuration key by group, with its description, and the saved value of plain keys.
- Change a value or clear it. Empty a plain field to remove the key.
- **Replace or remove secrets** (client secrets, API keys, passwords). A secret is never shown: the page only says *set* or *not set*, and the server never sends it.
- Search keys by name or description.
- See the **history**: which key was set or cleared, when and by whom. The values are never recorded.

## How a change is saved

1. The server builds the configuration file as it would be after your change and **loads it as a whole**. If that would fail (a wrong value, a missing partner key), nothing is written and you see which key is wrong.
2. The file is replaced in one step and keeps its owner-only permissions. Comments and unknown keys stay.
3. The page shows **Restart needed**. Changes apply after a restart, because the running process reads its configuration once at start.

## Restart

The button **Restart now** appears only when something starts the server again: the Docker image sets `QD_SUPERVISED=1` (Docker brings a stopped container back with its `restart` policy). Anywhere else (a bare `node` process, systemd without `Restart=`), restart the server yourself, or set `QD_SUPERVISED=1` once your process manager restarts it. The page reloads when the server answers again.

## What cannot be changed here

| Case | Why |
| --- | --- |
| `DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `ENCRYPTION_KEY_PREVIOUS` (shown as *locked*) | A wrong value locks everyone out or makes stored tokens unreadable. Change them in the file as described in the [configuration](configuration.md); move a database with [export and import](backup-and-move.md). |
| `QD_PLUGINS`, `REVIEW_CLAUDE_BIN` (shown as *locked*) | They name programs the server runs. Whoever may do that has access to the server itself: change them in the file or the environment. |
| Keys set by the platform: process environment or `KEY_FILE` secrets (shown as *from the platform*) | They win over the file, so a change here would have no effect. Change them where they are set. |
| Serverless platforms such as Vercel | The platform owns the environment; the page only shows. |
| Keys marked *planned* | They have no effect yet and are not listed. |

## Security

- Only admins, only in a browser session; access tokens get 403.
- Values of secrets are never returned, logged or stored in the history.
- Saving, restarting and testing connections ask for your password again when you signed in more than ten minutes ago; the answer counts for ten minutes. An account without a password signs out and in again instead.
- Changes need the CSRF token like every other change.

## Testing connections

At the top of the page: **Test GitHub** (are client id and secret accepted?), **Test OpenID Connect** (does the issuer answer with its discovery document?) and **Send test e-mail** (to your own address). The tests use the running configuration, so restart after a change. There is no test for the Claude token; a first review shows whether it works.
