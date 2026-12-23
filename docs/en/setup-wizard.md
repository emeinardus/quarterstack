# Setup wizard

When required values are missing (`QS_PUBLIC_URL`, `DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`), the server starts in **setup mode**. Only the setup endpoints and `/api/v1/meta` answer.

## Setup code

The container prints a one-time code to its log:

```
Setup-Code: 7KQ4-M2XD-9PLA
```

Without the code nobody can use the wizard. After five wrong codes the wizard is locked for 15 minutes. A new code is generated on every start in setup mode; after setup the setup endpoints return 404.

## Steps

1. **Setup code**
2. **Address and database**: public address (detected), SQLite (a file next to `quarterstack.env`, in Docker `/data`; the path can be changed) or PostgreSQL with a connection test. Keys that are in `quarterstack.env` already are kept. Session secret, encryption key and webhook secret are generated and never shown.
3. **GitHub**: register an app with the values shown, then enter its client id and secret. This also switches on *Sign in with GitHub*. You can finish without it and connect GitHub later on the *GitHub* page.

Then the wizard tries the database once more, writes `quarterstack.env` (mode 600, backup `quarterstack.env.bak`) and restarts. Docker's restart policy brings the instance back in normal mode; without a process manager the server ends here and you start it again yourself. The page that follows creates the first account, with GitHub or with e-mail and password ([Sign-in](sign-in.md#the-first-account)).

Everything else is set up where it is used: mail, OpenID Connect and Claude reviews in the [settings](settings.md), push messages per device under *Notifications* (the keys are created by the wizard).

## In the terminal: `qs setup`

`qs setup` is the wizard for every kind of installation. Run it on your own computer: `node qs.cjs setup` with the file from the [releases](getting-started.md#setup-wizard-without-cloning), or `pnpm qs setup` in a checkout. It first asks for the language, English or German; `--lang en` or `--lang de` skips that question.

**Three ways:**

| Way | What happens |
| --- | --- |
| Online, set up for me | You choose the places for backend, web app and database. A repository of yours deploys everything there and brings updates: [Your own deployment repository](own-repository.md) |
| On this computer or server, with Docker | writes a ready `compose.yaml`; you start it with `docker compose up -d` |
| Only a file with the settings | writes `platform.env` for a platform you set up yourself; nothing is deployed |

**One folder for everything.** All files go into `Quarterstack` on your desktop, or in your home folder on a machine without a desktop, with a folder per instance in it. The wizard puts a copy of itself there, with *Quarterstack Setup* to open it by double click next time. `--dir <folder>` takes another place. Inside the Docker image, in a checkout, or next to a `quarterstack.env` or `compose.yaml`, the wizard writes there instead, as `quarterstack.env`.

**What to have ready** for the online way: a GitHub account, the place for the backend, a domain with access to its DNS settings, and a PostgreSQL database (not on a server of your own). If the web app goes to web space, it should already exist, with the address created there and HTTPS switched on.

**While answering:**

- Choose with the arrow keys and Enter; `←` or `<` goes one question back. Where you type, Enter takes the suggestion in brackets. Answers you gave stay as suggestions, tokens and passwords too.
- Everything is tried out at once: rights of the GitHub account, Vercel token and project name, login and folders of the web space, SSH and Docker on a server, the connection to the database.
- The summary at the end shows all parts. Go ahead, or change one part. Before that nothing is created or changed.
- If something fails afterwards, all answers are kept: correct one or try again. When GitHub does not reach your web space, the wizard can upload the web app from your computer.
- A database that already belongs to a Quarterstack is noticed: take another one, or go on with its data (with the former encryption key, the stored connections keep working).
- Colours follow `NO_COLOR`; without a real terminal, everything is plain text with numbers to type.

Online, the wizard then waits for the deployment and shows what is left to do, such as the DNS record. The setup code for your account and the encryption key are in the file `keys.txt` in the folder of the instance, so they do not end up in a screenshot. Put both into your password manager and delete the file.

**Running it again** is safe. On this computer the keys of the instance stay as they are, and the file before is kept with the ending `.bak`; restart the instance afterwards. For an existing repository the wizard asks whether to change its settings, which keeps the keys, or to start over.

### Without questions

```bash
QS_PUBLIC_URL=https://quarterstack.example.org DATABASE_URL=sqlite:///data/quarterstack.db qs setup --non-interactive
```

This writes `quarterstack.env` from the environment variables of the command: every key of the [configuration](configuration.md), also as `KEY_FILE`. Missing secrets of the instance are generated, existing ones stay. It writes nothing and names every problem if an instance would not start with the result.

A Neon API key is used only during the run and not stored. Access data for a deployment repository is stored there as encrypted secrets.

## Adding a platform or database provider

A database provider is a `DatabaseOption` (`apps/cli/src/setup/types.ts`) in one file, listed in `apps/cli/src/setup/registry.ts`. Places for backend and web app: [Adding a place](own-repository.md#adding-a-place).

## On serverless platforms

Platforms that own the environment cannot run the browser wizard: nothing can be written there. Use `qs setup` on your computer; until the variables are set, `/api/v1/meta` lists the missing keys.

`qs setup` also asks how e-mails are sent (none, SMTP, Postmark, Resend) and, on a server that keeps running, whether Claude should review pull requests (Docker or local, with your token). With the browser wizard both belong in the settings afterwards.
