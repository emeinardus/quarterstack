# Command line (qd)

`qd` (long form `quarterdeck`) is part of every image and of `apps/cli`. It reads `QD_ENV_FILE` or `./quarterdeck.env`.

| Command | What it does |
| --- | --- |
| `qd setup` | Sets up an instance: backend target (own server, other platform, deployment repository), database (SQLite, PostgreSQL, new Neon database, …), web app address, sign-in. Generates secrets and applies the configuration to the chosen target after you confirm. See [Setup wizard](setup-wizard.md). |
| `qd setup --non-interactive` | The same without questions, with values from environment variables. See [Setup wizard](setup-wizard.md#without-questions). |
| `qd deploy [--web-only\|--backend-only]` | Brings web app and backend to what `quarterdeck.yaml` says. See [Your own deployment repository](own-repository.md). |
| `qd update [--pull-request]` | Moves `quarterdeck.yaml` to the newest version, in the file or as a pull request. |
| `qd jobs` | Calls digest and usage once, for backends that do not keep running. |
| `qd config init` | Creates `quarterdeck.env` with generated secrets (mode 600). Never overwrites an existing file. |
| `qd config check` | Validates the whole configuration and lists every problem. Never prints secrets. |
| `qd config check --connect` | Also connects to the database and reports pending migrations. |
| `qd db migrate` | Applies database migrations. |
| `qd db export [--out file]` | Writes all data to a file (mode 600) for backups and moving between databases. See [Backup and moving](backup-and-move.md). |
| `qd db import <file>` | Loads such a file into an empty database, all or nothing. |
| `qd demo load` / `qd demo remove` | Needs `qd login` with a `full` token. Adds three example projects with eight tasks and two linked notes, all named `Demo: …`, so you can look around; `remove` deletes them again (the two empty `Demo:` areas stay). Refuses to load twice. |
| `qd user reset-link <e-mail>` | Creates a one-time link (30 minutes) to set a new password, for instances without e-mail. See [Your account](account.md). |
| `qd user first-code` | Prints the `Setup-Code` that the first account needs. See [Sign-in](sign-in.md#the-first-account). |
| `qd keys rotate` | Writes stored tokens again with the new `ENCRYPTION_KEY`. See [Security](security.md). |
| `qd conformance <api address> --email <e>` | Checks a backend against the API contract (password in `QD_PASSWORD`). Creates data, use a test instance. See [HTTP API](api.md). |
| `qd vapid` | Prints a new key pair for web push (`WEB_PUSH`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`), ready for `quarterdeck.env`. See [Push notifications](push.md). |
| `qd login --url <address> --token <token>` | Checks a personal access token and saves it (mode 600). `QD_URL` and `QD_TOKEN` in the environment take precedence. See [Skills](skills.md). |
| `qd logout` | Forgets the saved token. |
| `qd skills list`, `pull <name> --to <folder>`, `push <folder>`, `check <folder>` | Work with your skills from the terminal. |
| `qd --version` | Prints the version. |

In Docker: `docker compose run --rm quarterdeck qd config check --connect`.

The single file `qd.cjs` does not include the SQLite driver. For database commands on a SQLite file, run `npm install better-sqlite3` in the folder of `qd.cjs`, or use `qd` inside the Docker image. PostgreSQL works as is.
