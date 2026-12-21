# Status

Quarterdeck is in early development. This page lists what works today.

| Feature | Status |
| --- | --- |
| Central configuration with validation, `_FILE` secrets, secret masking | works |
| Setup mode with setup code and browser wizard; `qd setup` in the terminal | works (in the browser wizard the e-mail, Claude and GitHub App steps follow; `qd setup` offers the GitHub App) |
| Server (Docker, Node), container platforms, serverless entry with Vercel template | works |
| `qd setup` targets: own server, other platform, Vercel; databases: SQLite, PostgreSQL, Neon | works (more platform plugins welcome) |
| SQLite and PostgreSQL | works |
| Sign-in: e-mail and password, OpenID Connect, GitHub; sessions; CSRF protection | works |
| Account: profile, language, password change and reset, signed-in devices, delete account | works |
| Overview page, sidebar, command palette (⌘K) | works |
| Projects and areas (API and web app) | works |
| Tasks, Markdown notes, search over projects, tasks and notes | works |
| Inbox, daily notes, `[[links]]` with backlinks, tags, bookmarks, share from the phone (second brain); the graph view is a list of links, not a drawing | works |
| GitHub: connect accounts (several, also organizations), choose repositories, link them to projects | works |
| GitHub data: pull requests and issues of selected repositories, refresh on demand, issue → task | works |
| GitHub webhooks: live updates of pull requests and issues, repository renames | works |
| Notifications: inbox, rules per category, e-mail by SMTP, Resend or Postmark, delivery log | works |
| Push notifications to browsers and phones (VAPID, devices per person, allowed push services) | works; off by default |
| Daily digest: summary at your time and time zone, once per day, inbox or e-mail | works |
| Automatic refresh without webhooks | planned |
| Skills manager: Claude format, versions with compare and restore, ZIP import and export, projects, command line (`qd skills`), access tokens | works |
| Releases: overview of tracked repositories, version suggestion from Conventional Commits, notes from GitHub, draft or publish with safety checks | works |
| Claude reviews: rules per repository and branch, your own skills as review instructions, runs in a throwaway container or locally, read-only Claude, posted as one review on request (never approves or merges) | works; needs a long-running server |
| Cloud usage: accounts with encrypted credentials, provider plugins (JSON endpoint, manual, your own via `QD_PLUGINS`), warnings at 80 % and 95 %, grouped by your areas | works; vendor-specific plugins not included yet |
| Export and import of all data (`qd db export/import`): backups, SQLite to PostgreSQL and back | works |
| Demo data: `qd demo load` and `qd demo remove` | works |
| Settings page: change keys and secrets in the browser (admins), validated before writing, history, restart | works; secrets can be replaced, never read |

Keys marked *planned* in the [configuration](configuration.md) are validated already but have no effect yet.

## Not available yet

These are part of the plan for 1.0 and are missing today.

- Notifications and the daily digest in each account's language (they use `NOTIFICATION_LANGUAGE`).
- GitHub App mode is built and tested against a stand-in only; verifying it needs a real GitHub App.
- E-mail and Claude steps in the wizard, connection tests in the settings.
- A stable release: images and the setup wizard are published as `edge` builds only.
- Proof of the Vercel, Neon and Cloudflare usage plugins with real accounts; plugins for AWS and Azure.
- Offline reading and capture, graph drawing, standup, focus block, snippets.
- Conformance suite for GitHub, releases, reviews, cloud usage and settings (the OpenAPI contract and the suite for the core areas exist).
- Without effect even though accepted: `QUEUE_DRIVER`, `REDIS_URL`, `STORAGE_DRIVER`, `S3_*`.
