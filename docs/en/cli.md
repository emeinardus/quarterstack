# Command line (qs)

`qs` (long form `quarterstack`) is part of every image and of `apps/cli`. It reads `QS_ENV_FILE` or `./quarterstack.env`.

| Command | What it does |
| --- | --- |
| `qs setup [--lang en\|de]` | Sets up an instance: how and where it runs, address, database, sign-in. Tries everything out, asks for agreement and applies it. `--source owner/name` takes Quarterstack from a fork. See [Setup wizard](setup-wizard.md). |
| `qs setup --non-interactive` | The same without questions, with values from environment variables. See [Setup wizard](setup-wizard.md#without-questions). |
| `qs deploy [--web-only\|--backend-only]` | Brings web app and backend to what `quarterstack.yaml` says. See [Your own deployment repository](own-repository.md). |
| `qs update [--pull-request]` | Moves `quarterstack.yaml` to the newest version, in the file or as a pull request. |
| `qs jobs` | Calls digest and usage once, for backends that do not keep running. |
| `qs config init` | Creates `quarterstack.env` with generated secrets (mode 600). Never overwrites an existing file. |
| `qs config check` | Validates the whole configuration and lists every problem. Never prints secrets. |
| `qs config check --connect` | Also connects to the database and reports pending migrations. |
| `qs db migrate` | Applies database migrations. |
| `qs db export [--out file]` | Writes all data to a file (mode 600) for backups and moving between databases. See [Backup and moving](backup-and-move.md). |
| `qs db import <file>` | Loads such a file into an empty database, all or nothing. |
| `qs demo load` / `qs demo remove` | Needs `qs login` with a `full` token. Adds three example projects with eight tasks and two linked notes, all named `Demo: …`, so you can look around; `remove` deletes them again (the two empty `Demo:` areas stay). Refuses to load twice. |
| `qs user reset-link <e-mail>` | Creates a one-time link (30 minutes) to set a new password, for instances without e-mail. See [Your account](account.md). |
| `qs user first-code` | Prints the `Setup-Code` that the first account needs. See [Sign-in](sign-in.md#the-first-account). |
| `qs keys rotate` | Writes stored tokens again with the new `ENCRYPTION_KEY`. See [Security](security.md). |
| `qs conformance <api address> --email <e>` | Checks a backend against the API contract (password in `QS_PASSWORD`). Creates data, use a test instance. See [HTTP API](api.md). |
| `qs vapid` | Prints a new key pair for web push (`WEB_PUSH`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`), ready for `quarterstack.env`. See [Push notifications](push.md). |
| `qs login --url <address> --token <token>` | Checks a personal access token and saves it (mode 600). `QS_URL` and `QS_TOKEN` in the environment take precedence. See [Skills](skills.md). |
| `qs logout` | Forgets the saved token. |
| `qs skills list`, `pull <name> --to <folder>`, `push <folder>`, `check <folder>` | Work with your skills from the terminal. |
| `qs --version` | Prints the version. |

In Docker: `docker compose run --rm quarterstack qs config check --connect`.

The single file `qs.cjs` does not include the SQLite driver. For database commands on a SQLite file, run `npm install better-sqlite3` in the folder of `qs.cjs`, or use `qs` inside the Docker image. PostgreSQL works as is.
