# Security

- **One place for secrets:** `quarterdeck.env` (mode 600) or the platform's environment. `<KEY>_FILE` reads Docker/Kubernetes secrets. Secrets never reach the browser bundle or the logs.
- **Passwords:** Argon2id. **Session tokens:** random 256 bit, only the SHA-256 hash is stored.
- **Cookies:** `qd_session` httpOnly; Secure on HTTPS; SameSite=Lax, or None with `CORS_ORIGINS` for a frontend on another site.
- **CSRF:** double submit. Sign-in returns a token (also in `GET /auth/status`); the web app sends it as `X-CSRF-Token` on every changing request.
- **External sign-in:** state and PKCE verifier travel in a signed (HMAC with `SESSION_SECRET`), 10-minute, httpOnly cookie. Return targets are limited to the web app's own origins (no open redirect). Accounts are linked only by verified e-mail.
- **Stored tokens:** AES-256-GCM with `ENCRYPTION_KEY`, a fresh nonce per value, key versions for rotation.
- **Setup mode:** one-time setup code from the log, lock after five wrong codes, endpoints gone after setup.
- **Report a vulnerability:** please do not open a public issue; use "Report a vulnerability" in the repository's Security tab ([SECURITY.md](../../SECURITY.md)).
- **Access tokens:** `qd_pat_` plus 256 random bits, only the SHA-256 hash is stored, shown once. Scope `skills` reaches only `/api/v1/skills…`. No token can reach `/api/v1/tokens`, `/api/v1/auth…` or `/api/v1/me/sessions…`. A bad token is rejected, never silently turned into a cookie session. Uploaded skills are stored as data and never executed; `qd skills pull` refuses unsafe paths and writes no executable files.
- **GitHub writes:** Quarterdeck only creates a release, publishes a draft and asks for generated notes, each only when you press the button, with checks and an idempotency key against double clicks. A test fails if any other changing request to GitHub appears. See [Releases](releases.md). Reviews add one more: posting a review on a pull request, only on your click or by a rule you switched on, never approving or merging. See [Claude reviews](reviews.md) for how the checkout is cleaned and how Claude is kept read-only.
- **Cloud credentials:** stored encrypted like other tokens, never returned by the API, masked in error messages. The JSON endpoint plugin refuses private addresses by default and never follows redirects. Provider plugins from `QD_PLUGINS` are trusted code: the operator chooses them.
- **Push:** the server sends only to https addresses of allowed push services (`WEB_PUSH_ENDPOINT_HOSTS`), never to IP addresses or private names, so a registered device cannot turn the server into a request relay. Addresses and keys of devices are never shown again. See [Push notifications](push.md).
