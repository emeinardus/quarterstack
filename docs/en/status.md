# Status

Quarterstack is in early development. This page lists what works today.

| Feature | Status |
| --- | --- |
| Central configuration with validation, `_FILE` secrets, secret masking | works |
| Setup mode with setup code and browser wizard; `qs setup` in the terminal, also without questions (`--non-interactive`) | works |
| Server (Docker, Node), container platforms, serverless entry with Vercel template | works |
| `qs setup` targets: own server, other platform, deployment repository; databases: SQLite, PostgreSQL, Neon | works |
| Deployment repository with places of your choice. Backend: own server over SSH, Vercel, any system by script. Web app: with the backend, SFTP, FTPS, GitHub Pages, script. Updates as pull requests | works; the server place is tried with every build, the bundles run on Vercel; set up once end to end with Vercel, Neon and real web space |
| SQLite and PostgreSQL | works |
| Sign-in: e-mail and password, OpenID Connect, GitHub; sessions; CSRF protection | works |
| Account: profile, language, password change and reset, signed-in devices, delete account | works |
| Overview page, sidebar, command palette (⌘K) | works |
| Projects and areas (API and web app) | works |
| Tasks, Markdown notes, search over projects, tasks and notes | works |
| Inbox, daily notes, `[[links]]` with backlinks, tags, bookmarks, share from the phone (second brain); with a small graph per note | works |
| GitHub: connect accounts (several, also organizations), choose repositories, link them to projects | works |
| GitHub data: pull requests and issues of selected repositories, refresh on demand, issue → task | works |
| GitHub webhooks: live updates of pull requests and issues, repository renames | works |
| Notifications: inbox, rules per category, e-mail by SMTP, Resend or Postmark, delivery log | works |
| Push notifications to browsers and phones (VAPID, devices per person, allowed push services) | works; off by default |
| Daily digest: summary at your time and time zone, once per day, inbox or e-mail | works |
| Automatic refresh without webhooks | planned |
| Snippets, focus block, standup, offline reading and capture, graph of a note ([daily work](daily-work.md)) | works |
| Skills manager: stored in a GitHub repository you choose or create (tried against a stand-in for GitHub only), Claude format, versions with compare and restore, ZIP import and export, projects, command line (`qs skills`), access tokens | works |
| Releases: overview of tracked repositories, version suggestion from Conventional Commits, notes from GitHub, draft or publish with safety checks | works |
| Claude reviews: rules per repository and branch, your own skills as review instructions, runs in a throwaway container or locally, read-only Claude, posted as one review on request (never approves or merges) | works; needs a long-running server. In the published image it needs extra setup ([reviews](reviews.md)), tried with stand-ins only |
| Cloud usage: accounts with encrypted credentials, provider plugins (JSON endpoint, manual, your own via `QS_PLUGINS`), warnings at 80 % and 95 %, grouped by your areas | works; optional Vercel, Neon and Cloudflare plugins (not yet verified with real accounts) |
| Export and import of all data (`qs db export/import`): backups, SQLite to PostgreSQL and back | works |
| Demo data: `qs demo load` and `qs demo remove` | works |
| Settings page: change keys and secrets in the browser (admins), validated before writing, history, restart | works; secrets can be replaced, never read |

Keys marked *planned* in the [configuration](configuration.md) are validated already but have no effect yet.

## Not available yet

These are part of the plan for 1.0 and are missing today.

- GitHub App mode is built and tested against a stand-in only; verifying it needs a real GitHub App.
- A stable release: images and the setup wizard are published as `edge` builds only.
- Proof of the Vercel, Neon and Cloudflare usage plugins with real accounts; plugins for AWS and Azure.
- Conformance suite for GitHub, releases, reviews, cloud usage and settings (the OpenAPI contract and the suite for the core areas exist).
- Without effect even though accepted: `QUEUE_DRIVER`, `REDIS_URL`, `STORAGE_DRIVER`, `S3_*`.
