# Getting started

## With Docker (recommended)

```bash
git clone https://github.com/emeinardus/quarterdeck
cd quarterdeck/deploy/compose
docker compose up -d
docker compose logs quarterdeck | grep "Setup-Code"
```

Open http://localhost:8080, enter the setup code and follow the [setup wizard](setup-wizard.md). It writes `quarterdeck.env` into the data volume and restarts. The first account you create becomes admin.

PostgreSQL instead of SQLite: `docker compose --profile postgres up -d` and choose PostgreSQL in the wizard.

## Without a browser

```bash
docker compose run --rm quarterdeck qd setup
```

## Without Docker

Requires Node.js 22 and pnpm.

```bash
pnpm install && pnpm build
QD_ENV_FILE=./quarterdeck.env node apps/api/dist/main.js
```

## Next steps

- Check the configuration: `qd config check --connect`
- Choose sign-in methods: [Sign-in](sign-in.md)
- Run the backend elsewhere: [Deployment](deployment.md)
- Change settings in the browser: [Settings page](settings.md)
- Back up or move the database: [Backup and moving](backup-and-move.md)
- Look around with example data: `qd login`, then `qd demo load` ([command line](cli.md))
- Restart behind a process manager: set `QD_SUPERVISED=1` (the Docker image does)
