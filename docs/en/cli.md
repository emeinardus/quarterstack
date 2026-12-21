# Command line (qd)

`qd` (long form `quarterdeck`) is part of every image and of `apps/cli`. It reads `QD_ENV_FILE` or `./quarterdeck.env`.

| Command | What it does |
| --- | --- |
| `qd setup` | Sets up the instance in the terminal: address, database, GitHub (optional), Claude token (optional). Generates secrets, writes `quarterdeck.env`, then checks it. |
| `qd config init` | Creates `quarterdeck.env` with generated secrets (mode 600). Never overwrites an existing file. |
| `qd config check` | Validates the whole configuration and lists every problem. Never prints secrets. |
| `qd config check --connect` | Also connects to the database and reports pending migrations. |
| `qd db migrate` | Applies database migrations. |
| `qd --version` | Prints the version. |

In Docker: `docker compose run --rm quarterdeck qd config check --connect`.
