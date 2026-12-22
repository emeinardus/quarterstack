# Your own deployment repository

For running web app, backend and database in different places, for example the web app on ordinary web space, the backend on Vercel and the database at Neon. A small repository of yours on GitHub says which version runs where, puts it there and proposes updates.

For everything on one server, Docker is simpler: [Getting started](getting-started.md).

## How it fits together

| | Quarterdeck's repository | Your repository |
| --- | --- | --- |
| Contains | the program code | `quarterdeck.yaml` and three short workflows, no code |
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
2. **Web app:** where it goes. For web space it connects at once, shows the folders and tells you when a password is wrong or the folder already has a website.
3. **Backend:** a Vercel token and the name of the project.
4. **Database, addresses, sign-in, mail:** as in the [setup wizard](setup-wizard.md).

Then it creates the repository, stores passwords and keys as encrypted repository secrets and starts the first deployment. Under *Actions* you see its progress and the DNS record the address of the backend needs. After you create that record, no further step is needed; *Actions → Deploy → Run workflow* checks everything again.

Create the first account right away with the `Setup-Code` the wizard prints at the end.

**Two addresses under one domain.** Use names such as `deck.example.org` and `deck-api.example.org`. Browsers otherwise treat them as different websites and block the sign-in.

## quarterdeck.yaml

```yaml
version: 1.4.0            # or edge: the newest build of main, not stable
frontend:
  type: sftp
  url: https://deck.example.org
  host: hosting.example.net
  user: me
  path: httpdocs          # the folder the address points to
  hostKey: SHA256:...     # the server's key; uploads stop when it changes
backend:
  type: vercel
  url: https://deck-api.example.org
  project: quarterdeck
settings:                 # any key of the configuration that is not secret
  LOG_LEVEL: info
```

Saving the file deploys it. A mistake in it is named before anything is changed.

| `frontend.type` | Where | Fields besides `url` | Secrets |
| --- | --- | --- | --- |
| `sftp` | web space or server with SFTP | `host`, `port`, `user`, `path`, `hostKey`, `replace` | `FRONTEND_PASSWORD` or `FRONTEND_SSH_KEY` |
| `ftps` | web space with encrypted FTP (FTPES) | `host`, `port`, `user`, `path`, `replace` | `FRONTEND_PASSWORD` |
| `github-pages` | GitHub Pages under a domain of your own | | |
| `folder` | any other host: the files are written to `path` (default `site`), you add the step that publishes them | `path` | |
| `external` | not deployed from here | | |

| `backend.type` | Where | Fields besides `url` | Secrets |
| --- | --- | --- | --- |
| `vercel` | Vercel, by uploading files; Vercel gets no access to your repositories | `project`, `team`, `region` | `VERCEL_TOKEN` |
| `external` | runs elsewhere, for example with Docker; you update it there | | |

- **Database:** any PostgreSQL, by the secret `DATABASE_URL`. To move, see [Backup and moving](backup-and-move.md).
- **`source: owner/name`** takes the versions of a fork.
- **`replace: true`** allows the first upload into a folder that has files already. Files with other names stay.
- Plain, unencrypted FTP is not supported: it would send the password readable.

### Secrets

Under *Settings → Secrets and variables → Actions*. The names are those of the [configuration](configuration.md). GitHub does not allow names that start with `GITHUB_`; put `QD_` in front of those, for example `QD_GITHUB_CLIENT_SECRET`. After changing one, run *Deploy* again.

Keep `ENCRYPTION_KEY` in a safe place as well. GitHub never shows a secret again, and without this key the stored tokens in a database backup are unreadable.

## Updates

Once a day the workflow *Update* looks for a new version and opens a pull request with its release notes. Merging it deploys the version; until then nothing changes. A newer version replaces the open pull request.

**Going back:** enter the earlier version. If the newer one changed the database, the earlier one may refuse to start; then restore the backup from before the update.

With `version: edge` there are no pull requests. *Actions → Deploy → Run workflow* takes the newest build.

## What a deployment does

1. Downloads the files of the version and compares their checksums.
2. Backend: checks the configuration, sets the variables (production only), uploads the files, waits, and asks the new backend for its version and its database.
3. Only if that worked: uploads the web app. Unchanged files are skipped, `index.html` comes last. It deletes only files it uploaded itself, and only two versions later.
4. Opens the web app as a browser would and names what is wrong, for example a web server that ignores `.htaccess`.

The uploaded `.htaccess` is for Apache and LiteSpeed. On other web servers, answer unknown addresses with `index.html` and send the headers from `deploy/docker/web.security-headers.conf`.

## Background jobs

A serverless backend sleeps between requests. The workflow *Background jobs* calls the daily digest, held notifications and usage numbers once an hour, so a digest arrives up to an hour after its time, sometimes later when GitHub is busy. In a private repository this uses about 750 Actions minutes a month. For exact times, delete `.github/workflows/jobs.yml` and let a cron service call the two addresses every minute, see [Notifications](notifications.md#daily-digest).

[Claude reviews](reviews.md) need a server that keeps running and are not available with this setup.

## Changing Quarterdeck itself

Fork the repository and switch on Actions there. Every push to `main` of your fork publishes a build. Set `source: you/quarterdeck` and `version: edge` in `quarterdeck.yaml`. New versions reach your fork with GitHub's *Sync fork*. The licence (AGPL) asks you to offer your changed code to the people who use your instance; the link in the app then points to your fork.

From a checkout, without publishing anything:

```bash
pnpm build && pnpm bundle:release
qd deploy --release dist/release     # in a folder with quarterdeck.yaml, secrets as environment variables
```

`--web-only` and `--backend-only` deploy one half.
