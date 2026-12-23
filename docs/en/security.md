# Security

- **One place for secrets:** `quarterstack.env` (mode 600) or the platform's environment. `<KEY>_FILE` reads Docker/Kubernetes secrets. Secrets never reach the browser bundle or the logs.
- **Passwords:** Argon2id. **Session tokens:** random 256 bit, only the SHA-256 hash is stored.
- **Cookies:** `qs_session` httpOnly; Secure on HTTPS; SameSite=Lax, or None with `CORS_ORIGINS` for a frontend on another site.
- **CSRF:** double submit. Sign-in returns a token (also in `GET /auth/status`); the web app sends it as `X-CSRF-Token` on every changing request. Changing requests with an `Origin` of another website are refused, also for sign-in and sign-out, and form posts are not read at all.
- **External sign-in:** state and PKCE verifier travel in a signed (HMAC with `SESSION_SECRET`), 10-minute, httpOnly cookie. Return targets are limited to the web app's own origins (no open redirect). Accounts are linked only when the provider **and** this instance know the address as confirmed, see [Sign-in](sign-in.md#linking-accounts).
- **Stored tokens:** AES-256-GCM with `ENCRYPTION_KEY`, a fresh nonce per value, the key can be changed (below).
- **Setup mode:** one-time setup code from the log, lock after five wrong codes, endpoints gone after setup. The **first account** needs a code as well (from the log or `qs user first-code`), so nobody who opens a fresh instance first becomes its admin.
- **Report a vulnerability:** please do not open a public issue; use "Report a vulnerability" in the repository's Security tab ([SECURITY.md](../../SECURITY.md)).
- **Access tokens:** `qs_pat_` plus 256 random bits, only the SHA-256 hash is stored, shown once. Scope `skills` reaches only `/api/v1/skills…`. No token can manage tokens, sessions or settings, or change or delete the account; this is fixed per route, not by comparing paths. Changing or resetting the password revokes all tokens. A bad token is rejected, never silently turned into a cookie session. Uploaded skills are stored as data and never executed; `qs skills pull` refuses unsafe paths and writes no executable files.
- **GitHub writes:** Quarterstack only creates a release, publishes a draft and asks for generated notes, each only when you press the button, with checks and an idempotency key against double clicks. A test fails if any other changing request to GitHub appears. See [Releases](releases.md). Reviews add one more: posting a review on a pull request, only on your click or by a rule you switched on, never approving or merging. See [Claude reviews](reviews.md) for how the checkout is cleaned and how Claude is kept read-only.
- **Cloud credentials:** stored encrypted like other tokens, never returned by the API, masked in error messages. When the address they are sent to changes, they have to be entered again. The JSON endpoint plugin refuses private addresses by default and never follows redirects. Provider plugins from `QS_PLUGINS` are trusted code: the operator chooses them.
- **Push:** the server sends only to https addresses of allowed push services (`WEB_PUSH_ENDPOINT_HOSTS`), never to IP addresses or private names, so a registered device cannot turn the server into a request relay. Addresses and keys of devices are never shown again. See [Push notifications](push.md).
- **Sign-in failures:** wrong passwords are counted per account and per address in a 15-minute window. After `LOGIN_MAX_FAILURES` failures (default 10; five times as many per address) further attempts get `429` with `Retry-After`; a success clears the count. The same limit counts wrong passwords given inside a session (new address, new password, deletion, confirmation) and wrong setup codes. The address is only right with a matching `TRUST_PROXY`. The count is in memory, per server process: it slows guessing down, it does not replace a firewall or a strong password.
- **Headers:** every response carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, a restrictive `Permissions-Policy` and `Cross-Origin-Opener-Policy`; over https also `Strict-Transport-Security`. The pages of the web app carry a content security policy: only its own scripts, no framing, connections only to its own server. The web container (frontend on its own origin) sets the same headers except the content security policy, because it cannot know the API address; add one at your proxy if you want it.
- **Settings page:** admins only, browser session only, with the password again when the sign-in is more than ten minutes ago, whole-file validation before writing, secrets never returned, history without values. See [Settings page](settings.md).
- **Dependencies:** `pnpm audit --prod` is part of the release check. An advisory on `zod` (memory use when validating very large arrays, version 4 line) is known; Quarterstack uses zod 3, bounds every array in request bodies and limits bodies to 1 MB (skills: 12 MB, only with credentials), and will move to the fixed zod release when the configuration code is migrated.

## Changing the encryption key

Stored GitHub tokens and cloud credentials are encrypted with `ENCRYPTION_KEY`. To replace it:

1. Make a backup (`qs db export`) and keep the old key with it.
2. Create a new key: `openssl rand -base64 32`.
3. Set `ENCRYPTION_KEY` to the new key and `ENCRYPTION_KEY_PREVIOUS` to the old one, then restart. Both keys can read from now on.
4. Run `qs keys rotate` with the same configuration (Docker: `docker compose run --rm quarterstack qs keys rotate`). On serverless platforms, run it on your computer with these values and the database address.
5. Remove `ENCRYPTION_KEY_PREVIOUS` and restart.

Values that neither key can read are reported and left unchanged.
