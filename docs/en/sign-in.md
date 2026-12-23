# Sign-in

`AUTH_METHODS` selects any combination of these methods. Every method ends in the same Quarterstack session; the rest of the app does not care how someone signed in.

| Method | Value | Needs |
| --- | --- | --- |
| E-mail and password | `local` | nothing external |
| OpenID Connect | `oidc` | `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` |
| GitHub | `github` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |

## Who may create an account

`SIGNUP_MODE` applies to all methods:

- `first-user` (default): only the very first account can be created; it becomes admin.
- `open`: anyone can create an account.
- `closed`: nobody; existing accounts can still sign in.

### The first account

The first account becomes admin and therefore needs the **Setup-Code**. The server prints it to its log at every start while there is no account; `qs user first-code` prints it too (useful on serverless platforms, with the same configuration). After the browser wizard it is filled in for you. It applies to every sign-in method, and to `open` as well as `first-user`. The code is derived from `SESSION_SECRET`, so all server processes share it and it changes with that key.

## E-mail and password

Passwords need at least 12 characters and are stored as Argon2id hashes (19 MiB memory, 2 iterations). Unknown e-mail and wrong password give the same answer.

## OpenID Connect

Works with any standards-compliant provider, for example Keycloak, Authentik, Auth0, Microsoft Entra, Google or Supabase Auth (OAuth 2.1 server). Steps:

1. Register an application at your provider (confidential client, authorization code flow).
2. Redirect URI: `<API address>/v1/auth/oidc/callback`, e.g. `https://qs.example.org/api/v1/auth/oidc/callback`.
3. Set `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, optionally `OIDC_DISPLAY_NAME` and `OIDC_SCOPES`.
4. Add `oidc` to `AUTH_METHODS`.

An `http://` issuer works too, for example a provider in the same private network; the client secret then travels unencrypted.

Quarterstack uses discovery, PKCE (S256) and validates the ID token (openid-client).

## GitHub

Uses the same GitHub app as the GitHub connection. Callback URL at GitHub: `<API address>/v1/auth/github/callback`. Quarterstack reads the primary verified e-mail (`read:user user:email`). Connecting accounts and choosing repositories is described in [GitHub connection](github.md).

## Linking accounts

On sign-in with a provider:

1. A known provider identity signs into its account.
2. Otherwise an account with the same e-mail is linked, if the address is **confirmed on both sides**: by the provider, and on this instance. Otherwise somebody could register your address first and wait for you to sign in.
   An address counts as confirmed here after a verified external sign-in or a password reset through a mailed link (or `qs user reset-link`), and for the first account. Changing the address clears it. If you get the message that nobody confirmed it, use *Forgot password* once and sign in with the provider again.
3. Otherwise a new account is created if `SIGNUP_MODE` allows it.

## Sessions

- Server-side sessions, 30 days; only a SHA-256 hash of the token is stored.
- Cookie `qs_session`: httpOnly, Secure on HTTPS, SameSite=Lax (or None with `CORS_ORIGINS`).
- Signed-in users see and end their sessions (`/api/v1/me/sessions`).
- Changing requests need the CSRF token (`X-CSRF-Token` header), see [Security](security.md).
