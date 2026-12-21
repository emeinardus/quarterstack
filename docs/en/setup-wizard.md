# Setup wizard

When required values are missing (`QD_PUBLIC_URL`, `DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`), the server starts in **setup mode**. Only the setup endpoints and `/api/v1/meta` answer.

## Setup code

The container prints a one-time code to its log:

```
Setup-Code: 7KQ4-M2XD-9PLA
```

Without the code nobody can use the wizard. After five wrong codes the wizard is locked for 15 minutes. A new code is generated on every start in setup mode; after setup the setup endpoints return 404.

## Steps

1. **Setup code**
2. **Address and database**: public address (detected), SQLite with one click or PostgreSQL with a connection test. Session secret, encryption key and webhook secret are generated and never shown.
3. **GitHub** (optional): client id and secret of an OAuth app. Callback: `<address>/api/v1/github/callback`. Can be added later.
4. **Sign-in**: e-mail and password, OpenID Connect and/or GitHub. See [Sign-in](sign-in.md).
5. **Review and save**: writes `quarterdeck.env` (mode 600, backup `quarterdeck.env.bak`) and restarts. Docker's restart policy brings the instance back in normal mode.

## In the terminal

`qd setup` asks the same questions and writes the same file.

## On serverless platforms

On platforms that own the environment (e.g. Vercel) nothing can be written. The wizard is not offered; `/api/v1/meta` lists the missing keys, and you set them as the platform's environment variables.
