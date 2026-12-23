# Getting started

## With Docker (recommended)

```bash
git clone https://github.com/emeinardus/quarterstack
cd quarterstack/deploy/compose
docker compose up -d
docker compose logs quarterstack | grep "Setup-Code"
```

Open http://localhost:8080, enter the setup code and follow the [setup wizard](setup-wizard.md). It writes `quarterstack.env` into the data volume and restarts. The first account you create becomes admin; the wizard hands its code over to the sign-up form. If you configure the instance without the wizard, take the `Setup-Code` from the log or run `qs user first-code`.

PostgreSQL instead of SQLite: `docker compose --profile postgres up -d` and choose PostgreSQL in the wizard. Its address there is `postgres://quarterstack:change-me@postgres:5432/quarterstack`; change the password in `compose.yaml` before the first start.

## Without a browser

```bash
docker compose run --rm quarterstack qs setup
docker compose restart quarterstack   # reads the new file
```

## Setup wizard without cloning

Every green build of `main` publishes container images (tag `edge`, not a stable release) and the wizard as one file, `qs.cjs` (needs Node.js 22).

```bash
# download qs.cjs from the "edge" release on GitHub, then
node qs.cjs setup
```

It asks how Quarterstack should run: online at places of your choice ([deployment repository](own-repository.md)), or on this computer or server with Docker. For the second it writes a `compose.yaml` into the folder `Quarterstack` on your desktop, which you start with `docker compose up -d`. The same wizard is inside the image, for a machine without Node.js:

```bash
docker run --rm -it -v quarterstack-data:/data ghcr.io/emeinardus/quarterstack:edge qs setup
docker run -d --name quarterstack --restart unless-stopped -p 8080:8080 -v quarterstack-data:/data ghcr.io/emeinardus/quarterstack:edge
```

Both commands have to name the same volume. The Compose file uses one of its own; with it, use `docker compose run` as above.

While the repository is private, downloading needs a GitHub sign-in (`gh release download edge -p qs.cjs`, `docker login ghcr.io`).

## Without Docker

Requires Node.js 22 and pnpm.

```bash
pnpm install && pnpm build
QS_ENV_FILE=./quarterstack.env node apps/api/dist/main.js
```

After the wizard has saved, the server ends: run the last command again.

## Next steps

- Check the configuration: `qs config check --connect`
- Choose sign-in methods: [Sign-in](sign-in.md)
- Run the backend elsewhere: [Deployment](deployment.md)
- Change settings in the browser: [Settings page](settings.md)
- Back up or move the database: [Backup and moving](backup-and-move.md)
- Widgets and pages with nothing behind them yet have a *Set up* button. Look around with example data: `qs login`, then `qs demo load` ([command line](cli.md))
- Restart behind a process manager: set `QS_SUPERVISED=1` (the Docker image does)
