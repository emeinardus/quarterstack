# Your account

Everything about your own account is under **More → Account**.

## Profile

- **Name** and **time zone** (an IANA name such as `Europe/Berlin`; the daily digest and due dates use it).
- **E-mail address.** Changing it asks for your current password. Accounts without a password get their address from the sign-in provider and cannot change it here.
- **Language** is chosen under **More → Language** and saved with the account, so it applies on every device after sign-in. See [Language](language.md).

## Password

Changing it needs the current password and at least 12 characters. All other devices are signed out. Wrong current passwords count against the sign-in failure limit (`LOGIN_MAX_FAILURES`).

## Forgotten password

**Sign in → Forgot password?** The link works once and for 30 minutes. A new password ends all sessions. The answer is the same whether the address has an account or not.

How the link reaches you depends on the instance:

- With e-mail configured (`MAIL_DRIVER` `smtp`, `resend` or `postmark`), it is sent to your address.
- With `MAIL_DRIVER=log` nothing is sent. Whoever runs the instance creates the link with `qd user reset-link <e-mail>` and hands it to you. It needs the same configuration as the server (`quarterdeck.env`), for Docker: `docker compose run --rm quarterdeck qd user reset-link <e-mail>`.

An account that only uses GitHub or OpenID Connect can set a password this way too, if `local` is part of `AUTH_METHODS`.

## Signed-in devices

The list shows every session with its browser and sign-in time. **Sign out** ends one of them.

## Delete account

Type your e-mail address and, if the account has one, your password. The account and everything that belongs to it (projects, tasks, notes, skills, connections, tokens) is removed from the database at once. Backups and export files you made earlier are not touched. The only administrator of an instance cannot delete their account.

## API

| Endpoint | Does |
| --- | --- |
| `GET /api/v1/me` | Profile |
| `PATCH /api/v1/me` | `name`, `email` (with `currentPassword`), `timezone`, `language` (`en`, `de`, `null`) |
| `POST /api/v1/me/password` | `currentPassword`, `password` |
| `GET /api/v1/me/sessions`, `DELETE /api/v1/me/sessions/:id` | Sessions |
| `DELETE /api/v1/me` | `email`, `password` |
| `POST /api/v1/auth/password-reset` | `email`; always `202` |
| `POST /api/v1/auth/password-reset/confirm` | `token`, `password` |

Access tokens can read the profile; changing or deleting the account needs a browser session.
