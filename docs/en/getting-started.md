# Getting started

## With Docker (recommended)

```bash
git clone https://github.com/emeinardus/quarterdeck
cd quarterdeck/deploy/compose
docker compose up -d
docker compose logs quarterdeck | grep "Setup-Code"
```

Open http://localhost:8080, enter the setup code and follow the [setup wizard](setup-wizard.md). It writes `quarterdeck.env` into the data volume and restarts. The first account you create becomes admin; the wizard hands its code over to the sign-up form. If you configure the instance without the wizard, take the `Setup-Code` from the log or run `qd user first-code`.

PostgreSQL instead of SQLite: `docker compose --profile postgres up -d` and choose PostgreSQL in the wizard. Its address there is `postgres://quarterdeck:change-me@postgres:5432/quarterdeck`; change the password in `compose.yaml` before the first start.

## Without a browser

```bash
docker compose run --rm quarterdeck qd setup
docker compose restart quarterdeck   # reads the new file
```

## Setup wizard without cloning

Every green build of `main` publishes container images (tag `edge`, not a stable release) and the wizard as one file, `qd.cjs` (needs Node.js 22).

```bash
# download qd.cjs from the "edge" release on GitHub, then
node qd.cjs setup
```

It asks how Quarterdeck should run: online at places of your choice ([deployment repository](own-repository.md)), or on this computer or server with Docker. For the second it writes a `compose.yaml` into the folder `Quarterdeck` on your desktop, which you start with `docker compose up -d`. The same wizard is inside the image, for a machine without Node.js:

```bash
docker run --rm -it -v quarterdeck-data:/data ghcr.io/emeinardus/quarterdeck:edge qd setup
docker run -d --name quarterdeck --restart unless-stopped -p 8080:8080 -v quarterdeck-data:/data ghcr.io/emeinardus/quarterdeck:edge
```

Both commands have to name the same volume. The Compose file uses one of its own; with it, use `docker compose run` as above.

While the repository is private, downloading needs a GitHub sign-in (`gh release download edge -p qd.cjs`, `docker login ghcr.io`).

## Without Docker

Requires Node.js 22 and pnpm.

```bash
pnpm install && pnpm build
QD_ENV_FILE=./quarterdeck.env node apps/api/dist/main.js
```

After the wizard has saved, the server ends: run the last command again.

## Next steps

- Check the configuration: `qd config check --connect`
- Choose sign-in methods: [Sign-in](sign-in.md)
- Run the backend elsewhere: [Deployment](deployment.md)
- Change settings in the browser: [Settings page](settings.md)
- Back up or move the database: [Backup and moving](backup-and-move.md)
- Widgets and pages with nothing behind them yet have a *Set up* button. Look around with example data: `qd login`, then `qd demo load` ([command line](cli.md))
- Restart behind a process manager: set `QD_SUPERVISED=1` (the Docker image does)
