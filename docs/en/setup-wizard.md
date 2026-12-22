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
2. **Address and database**: public address (detected), SQLite (a file next to `quarterdeck.env`, in Docker `/data`; the path can be changed) or PostgreSQL with a connection test. Keys that are in `quarterdeck.env` already are kept. Session secret, encryption key and webhook secret are generated and never shown.
3. **GitHub**: register an app with the values shown, then enter its client id and secret. This also switches on *Sign in with GitHub*. You can finish without it and connect GitHub later on the *GitHub* page.

Then the wizard tries the database once more, writes `quarterdeck.env` (mode 600, backup `quarterdeck.env.bak`) and restarts. Docker's restart policy brings the instance back in normal mode; without a process manager the server ends here and you start it again yourself. The page that follows creates the first account, with GitHub or with e-mail and password ([Sign-in](sign-in.md#the-first-account)).

Everything else is set up where it is used: mail, OpenID Connect and Claude reviews in the [settings](settings.md), push messages per device under *Notifications* (the keys are created by the wizard).

## In the terminal: `qd setup`

`qd setup` is the wizard for every kind of installation, including platforms where the browser wizard cannot write anything. Run it on your own computer from a checkout of the repository (`pnpm install && pnpm build && pnpm qd setup`). It asks, in this order:

1. **Where the backend runs.** Every target is a plugin (`apps/cli/src/setup/targets`):
   | Target | What the wizard does |
   | --- | --- |
   | Own server or Docker host | writes `quarterdeck.env` (mode 600), then checks it including the database connection |
   | Other platform (AWS, Azure, Google Cloud, Kubernetes, Fly, Render, …) | writes `quarterdeck.platform.env` for you to import into the platform's variables or secret store; you run the Docker image there |
   | GitHub repository of your own | creates a small repository that puts the web app on your web space and the backend on Vercel, and proposes updates; see [Your own deployment repository](own-repository.md) |
   | Vercel | with your Vercel token: creates or updates the project (root directory `deploy/vercel`), sets the variables for production (secrets as *sensitive*), starts a production deployment from your Git repository |
2. **Where the data lives.** Also plugins (`apps/cli/src/setup/databases`): SQLite file (only for targets with a persistent disk), any PostgreSQL by connection string (self-hosted, Supabase, Amazon RDS, Azure Database, Neon, …), or a new Neon database created with your Neon API key (pooled connection for serverless targets).
3. **Where the web app is**: served by the backend under one address, or hosted separately (then API address and `CORS_ORIGINS` are set too).
4. **Sign-in**: e-mail and password, OpenID Connect, GitHub; the wizard prints the callback URLs to register.
5. **Push**: browser push messages (optional); the VAPID keys are created for you. See [Push notifications](push.md).
6. **Summary**: all values with secrets masked. Nothing is written or sent before you confirm.

At the end the wizard prints the `Setup-Code` for the first account.

Preview deployments of Vercel get no variables: they are built from branches nobody reviewed yet and must not reach the production database. If an earlier version of the wizard set them for previews as well, remove them in the project settings. For working previews, set variables with a separate database and keys.

**Running it again** for the same instance is safe: `SESSION_SECRET`, `ENCRYPTION_KEY`, the webhook, cron and VAPID keys stay as they are, because stored tokens are encrypted with them. For your own server they are read from `quarterdeck.env` (the file before is kept as `quarterdeck.env.bak`), on Vercel the variables that exist are left alone. For another platform the wizard cannot see them: keep the values the platform has.

On your own server, restart the instance afterwards (`docker compose restart quarterdeck`); it reads the file only when it starts.

### Without questions

```bash
QD_PUBLIC_URL=https://quarterdeck.example.org DATABASE_URL=sqlite:///data/quarterdeck.db qd setup --non-interactive
```

This writes `quarterdeck.env` from the environment variables of the command: every key of the [configuration](configuration.md), also as `KEY_FILE`. Missing secrets of the instance are generated, existing ones stay. It writes nothing and names every problem if an instance would not start with the result.

Tokens for Vercel or Neon are used only during the run and are not stored.

## Adding a platform or database provider

Implement `BackendTarget` or `DatabaseOption` (`apps/cli/src/setup/types.ts`) in one file and list it in `apps/cli/src/setup/registry.ts`. The application itself does not change. Templates a platform needs (like `deploy/vercel`) go under `deploy/`.

## On serverless platforms

Platforms that own the environment cannot run the browser wizard: nothing can be written there. Use `qd setup` on your computer; until the variables are set, `/api/v1/meta` lists the missing keys.

`qd setup` also asks how e-mails are sent (none, SMTP, Postmark, Resend) and, on a server that keeps running, whether Claude should review pull requests (Docker or local, with your token). With the browser wizard both belong in the settings afterwards.
