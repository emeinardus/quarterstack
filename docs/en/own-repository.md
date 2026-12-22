# Your own deployment repository

A small repository of yours on GitHub says which version of Quarterdeck runs where, puts it there and proposes updates. You choose the place for the backend, the web app and the database separately, and nothing is preselected: a server of your own, web space, a platform, or any other system through a script.

To try Quarterdeck on one machine, Docker alone is quicker: [Getting started](getting-started.md).

## How it fits together

| | Quarterdeck's repository | Your repository |
| --- | --- | --- |
| Contains | the program code | `quarterdeck.yaml` and two or three short workflows, no code |
| Publishes | finished files for every version | the version you chose, to the places you chose |
| Changes | with every release | when you change a setting or accept an update |

Because your repository has no copy of the code, an update never causes merge conflicts. It may be private.

## Create it

You need Node.js 22, a GitHub account, and the access data of the places you want to use.

```bash
node qd.cjs setup      # choose "A GitHub repository of your own"
```

`qd.cjs` is one file from the [releases](getting-started.md#setup-wizard-without-cloning). It asks for:

1. **GitHub:** the account of the `gh` program, or a token that is used only now. If Quarterdeck's repository is private, also a token that may read it.
2. **Backend:** where it runs. What does not work in a place is shown with it. The login is tried out at once.
3. **Web app:** where it goes, or together with the backend. For web space it shows the folders and tells you when one already has a website.
4. **Database, addresses, sign-in, mail:** as in the [setup wizard](setup-wizard.md).

Then it creates the repository, stores passwords and keys as encrypted repository secrets and starts the first deployment. Under *Actions* you see its progress and what is left to do, for example a DNS record. After that no further step is needed; *Actions → Deploy → Run workflow* checks everything again.

Create the first account right away with the `Setup-Code` the wizard prints at the end.

**With two addresses, put both under one domain.** Use names such as `deck.example.org` and `deck-api.example.org`. Browsers otherwise treat them as different websites and block the sign-in.

## quarterdeck.yaml

Web app on web space, backend on a server of your own:

```yaml
version: 1.4.0            # or edge: the newest build of main, not stable
frontend:
  type: sftp
  url: https://deck.example.org
  host: hosting.example.net
  user: me
  path: httpdocs          # the folder the address points to
  hostKey: SHA256:...     # the server's key; deployments stop when it changes
backend:
  type: server
  url: https://deck-api.example.org
  host: server.example.org
  user: deploy
  hostKey: SHA256:...
settings:                 # any key of the configuration that is not secret
  LOG_LEVEL: info
```

Saving the file deploys it. A mistake in it is named before anything is changed. To move a part, change its block; the other one stays as it is.

| `backend.type` | Where | Fields besides `url` | Secrets |
| --- | --- | --- | --- |
| `server` | a server with Docker, over SSH | `host`, `port`, `user`, `hostKey`, `path`, `https`, `listen` | `BACKEND_SSH_KEY` or `BACKEND_PASSWORD`; `REGISTRY_TOKEN` while the image is private |
| `vercel` | Vercel, by uploading files; Vercel gets no access to your repositories | `project`, `team`, `region` | `VERCEL_TOKEN` |
| `script` | any other system: a script in your repository | `run`, `keepsRunning` | whatever your script needs |
| `external` | runs elsewhere and is updated there | | |

| `frontend.type` | Where | Fields besides `url` | Secrets |
| --- | --- | --- | --- |
| `backend` | together with the backend, under one address (both `url` the same) | | |
| `sftp` | web space or server with SFTP | `host`, `port`, `user`, `path`, `hostKey`, `replace` | `FRONTEND_PASSWORD` or `FRONTEND_SSH_KEY` |
| `ftps` | web space with encrypted FTP (FTPES) | `host`, `port`, `user`, `path`, `replace` | `FRONTEND_PASSWORD` |
| `github-pages` | GitHub Pages under a domain of your own | | |
| `script` | any other place: a script in your repository | `run` | whatever your script needs |
| `external` | is updated elsewhere | | |

- **Database:** any PostgreSQL, by the secret `DATABASE_URL`; on a server also SQLite (`sqlite:///data/quarterdeck.db`). To move, see [Backup and moving](backup-and-move.md).
- **`source: owner/name`** takes the versions of a fork.
- **`replace: true`** allows the first upload into a folder that has files already. Files with other names stay.
- Plain, unencrypted FTP is not supported: it would send the password readable.

### A server of your own

It needs Docker with the compose plugin, and the user has to be allowed to use it (group `docker`). The deployment writes `compose.yaml` into the folder `path` (default `quarterdeck`), readable only for that user, and starts the image. Data lives in the Docker volume `quarterdeck_data`.

- `https: caddy` (default): a second container answers on ports 80 and 443 and gets the certificate itself. Point the address to the server.
- `https: own`: your own web server has the certificate and passes requests on to `listen` (default `127.0.0.1:8080`).
- Additions of your own go into `compose.override.yaml` in the same folder. Docker reads both; a deployment never touches it.
- With `REVIEW_RUNNER: docker` under `settings` and the secret `CLAUDE_CODE_OAUTH_TOKEN`, [Claude reviews](reviews.md) work too. The container then gets access to Docker, which means full control over the server.

### Any other system

With `type: script` the deployment runs a script of your repository (`deploy-backend.sh`, `deploy-frontend.sh`) and checks afterwards that the new version answers. The script gets the container image, the finished files, the complete configuration and all repository secrets; the comments at its top explain them, with examples for Azure, Fly, Kubernetes, Cloudflare and others. If your tool has a GitHub Action, add it as a step before `qd.cjs deploy` in `.github/workflows/deploy.yml`, for example to sign in.

`keepsRunning: false` is for function platforms.

### Secrets

Under *Settings → Secrets and variables → Actions*. The names are those of the [configuration](configuration.md). GitHub does not allow names that start with `GITHUB_`; put `QD_` in front of those, for example `QD_GITHUB_CLIENT_SECRET`. After changing one, run *Deploy* again.

Keep `ENCRYPTION_KEY` in a safe place as well. GitHub never shows a secret again, and without this key the stored tokens in a database backup are unreadable.

## Updates

Once a day the workflow *Update* looks for a new version and opens a pull request with its release notes. Merging it deploys the version; until then nothing changes. A newer version replaces the open pull request.

**Going back:** enter the earlier version. If the newer one changed the database, the earlier one may refuse to start; then restore the backup from before the update.

With `version: edge` there are no pull requests. *Actions → Deploy → Run workflow* takes the newest build.

## What a deployment does

1. Downloads the files of the version and compares their checksums.
2. Backend: checks that the configuration is complete, brings the new version to its place, waits, and asks it for its version.
3. Only if that worked: uploads the web app. Unchanged files are skipped, `index.html` comes last. It deletes only files it uploaded itself, and only two versions later.
4. Opens the web app as a browser would and names what is wrong, for example a web server that ignores `.htaccess`.

The uploaded `.htaccess` is for Apache and LiteSpeed. On other web servers, answer unknown addresses with `index.html` and send the headers from `deploy/docker/web.security-headers.conf`.

## Background jobs

On a server these run on their own. A function platform sleeps between requests; there the workflow *Background jobs* calls the daily digest, held notifications and usage numbers once an hour, so a digest arrives up to an hour after its time, sometimes later when GitHub is busy. In a private repository this uses about 750 Actions minutes a month. For exact times, delete `.github/workflows/jobs.yml` and let a cron service call the two addresses every minute, see [Notifications](notifications.md#daily-digest).

[Claude reviews](reviews.md) need a server that keeps running.

## Changing Quarterdeck itself

Fork the repository and switch on Actions there. Every push to `main` of your fork publishes a build. Set `source: you/quarterdeck` and `version: edge` in `quarterdeck.yaml`. New versions reach your fork with GitHub's *Sync fork*. The licence (AGPL) asks you to offer your changed code to the people who use your instance; the link in the app then points to your fork.

From a checkout, without publishing anything:

```bash
pnpm build && pnpm bundle:release
qd deploy --release dist/release     # in a folder with quarterdeck.yaml, secrets as environment variables
```

`--web-only` and `--backend-only` deploy one half.

### Adding a place

A place is one object in one file: `apps/cli/src/deploy/backends/` or `frontends/`, listed in the `index.ts` there. It names its fields for `quarterdeck.yaml`, says what does not work, asks its questions in the wizard and deploys (`apps/cli/src/deploy/adapter.ts`). Checking the configuration, downloading, waiting for the new version, the workflows and the wizard come from outside; nothing else has to change.
