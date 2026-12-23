# GitHub connection

Connect one or more GitHub accounts, choose which repositories Quarterstack tracks and assign them to your projects. Quarterstack **reads** the repositories themselves and their pull requests and issues. It writes only when you create a release (see [Releases](releases.md)), post a review (see [Claude reviews](reviews.md)) or change a [skill](skills.md), and only there into the repository you chose for skills.

## 1. Create an OAuth app at GitHub

At GitHub: *Settings → Developer settings → OAuth Apps → New OAuth App*.

| Field | Value |
| --- | --- |
| Homepage URL | your `QS_PUBLIC_URL` |
| Callback URL (Redirect URI) | `<API address>/v1/auth/github/callback` (the same address as for GitHub sign-in) |

The quickest way: an admin opens the **GitHub** page, which shows the values to enter on GitHub, takes the client id and secret, saves them and restarts the server. Or set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` yourself (see [Configuration](configuration.md)). Without them nothing can be connected. One OAuth app serves sign-in and the GitHub connection.

## 2. Permissions

Quarterstack asks GitHub for the permissions in `GITHUB_SCOPES`. The default is `repo`, which is what GitHub requires to list **private** repositories. GitHub's `repo` permission is broad (it also allows writing); Quarterstack only reads, except for releases, reviews and your skills repository (see [Releases](releases.md), [Claude reviews](reviews.md), [Skills](skills.md)). If you only need public repositories, set `GITHUB_SCOPES=public_repo`.

`GITHUB_AUTH_MODE=oauth` (default) uses the OAuth app above.

### Alternative: a GitHub App

A GitHub App is the narrower choice: you pick per account which repositories it may see, its rights are fine-grained, and its tokens last 8 hours (Quarterstack renews them by itself for up to 6 months without use). Create it at *Settings → Developer settings → GitHub Apps → New GitHub App*:

| Field | Value |
| --- | --- |
| Homepage URL | your `QS_PUBLIC_URL` |
| Callback URL | `<API address>/v1/auth/github/callback` |
| Expire user authorization tokens | on (default) |
| Webhook | optional: URL `<API address>/v1/webhooks/github`, secret = `GITHUB_WEBHOOK_SECRET`; otherwise untick *Active* |
| Repository permissions | *Metadata*: read, *Issues*: read, *Pull requests*: read and write (to post reviews), *Contents*: read and write (for releases and [skills](skills.md); read is enough without them), *Administration*: read and write (only to create a skills repository from Quarterstack) |
| Account permissions | *Email addresses*: read (only for sign-in with GitHub) |
| Events (with webhook) | Issues, Pull request, Repository |

Then set `GITHUB_AUTH_MODE=app`, `GITHUB_CLIENT_ID` (the app's *Client ID*, not the App ID), `GITHUB_CLIENT_SECRET` and, optionally, `GITHUB_APP_SLUG` (from `github.com/apps/<name>`). **Install the app** on your account or organization and choose the repositories; only those are listed in Quarterstack. With the short name set, the GitHub page links to the installation. A private key is not needed. After switching from an OAuth app, connect the accounts again.

This mode is tested against a stand-in for GitHub, not yet against a real GitHub App.

## 3. Connect and choose repositories

Web app: *More → GitHub*.

1. **Connect with GitHub.** GitHub asks for your consent and sends you back. The account then appears under *Accounts*.
2. **Choose repositories.** Lists every repository the account can see (up to 1,000), grouped by account or organization. Type to filter. Select up to 50 at a time and confirm. Repositories that are already selected are marked. **Also create a project for each** makes a project out of every new repository, in the area you choose; an area named like the GitHub organization is suggested. A project of the same name in that area that has no repository yet is used instead of a second one.
3. **Assign to a project.** Each selected repository has a project menu, with the area behind each project; its last entry makes a new project of the repository's name. A repository belongs to at most one project; a project can have several repositories. Deleting a project only detaches its repositories.
4. **Remove.** *Remove* stops tracking a repository. *Disconnect* deletes the stored token and the repositories chosen through that account.

**More than one account** (for example private and an organization's): connect each one in turn. GitHub always connects the account that is signed in at github.com at that moment, so switch accounts there first. Connecting the same account again replaces its token instead of adding a second entry.

## 4. Pull requests and issues

Web app: *More → Code* (`/github/activity`).

- **Refresh.** *Refresh* fetches pull requests and issues of the selected repositories from GitHub, one repository at a time. After you select new repositories this happens automatically.
- **By itself.** Opening *Today*, the GitHub page or the activity page fetches repositories that are older than 10 minutes (the oldest 20 at a time). Nothing is fetched while nobody is looking; for live changes use webhooks.
- **Incremental.** After the first sync only what changed since the last one is fetched (with 5 minutes of overlap). The first sync copies up to 500 most recently changed pull requests and 500 issues per repository; if there are more, the sync is marked as cut off (`truncated`). Newer changes are always fetched first.
- **Filter.** *Pull Requests* / *Issues* tabs, by repository, and *Only open*.
- **Issue → task.** *As task* creates a task from an issue in the project of its repository (assign the repository to a project first). The task links back to the issue. Pressing it again does not create a second task.
- **Last sync.** Each repository shows when it was last fetched. If a fetch failed, the reason is shown there; the next successful one clears it. Messages never contain the token.
- **Live updates** need a webhook (section 5); refreshing in the background without one follows in a later version.

Pull requests are *open*, *closed* or *merged*; drafts are marked. Issues do not include pull requests.

## 5. Live updates with webhooks (optional)

Without a webhook the data is as fresh as the last refresh. With one, GitHub sends every change to Quarterstack as it happens.

1. Make sure `GITHUB_WEBHOOK_SECRET` is set (the setup generates it). Without it webhooks are refused with `404`.
2. At GitHub: *repository → Settings → Webhooks → Add webhook*, or per organization under *Organization → Settings → Webhooks*.

| Field | Value |
| --- | --- |
| Payload URL | `<API address>/v1/webhooks/github` (also shown in the web app under *More → GitHub → Live updates*) |
| Content type | `application/json` |
| Secret | the value of `GITHUB_WEBHOOK_SECRET`: look it up in `quarterstack.env` or your platform's variables. The web app never shows a stored secret; there an admin can press *Make a new secret*, which asks for the password, shows the new value once and counts after a restart. Webhooks set up before need the new one too. |
| Events | *Let me select individual events*: **Issues**, **Pull requests**, **Repositories** |

3. GitHub sends a *ping*; in GitHub's *Recent deliveries* it should show a green check.

What happens:

- Pull requests and issues of every tracked repository are updated, for everyone on this instance who tracks it. For a private repository GitHub is asked at most every six hours whether the person can still see it; whoever lost access gets no more updates, and the repository says why. The repository then shows *live* with the time of the last webhook.
- A delivery that arrives late and carries older data never overwrites newer data. (GitHub's timestamps have a resolution of one second; two changes within the same second can arrive in either order.)
- When a repository is renamed, transferred, archived, made private or public, its entry follows. When it is deleted, a note appears on the repository; its data stays until you remove it. Tasks made from an issue keep the old repository name, so *As task* on the same issue after a rename makes a new task.
- Other events are accepted and ignored.

The address must be reachable from the internet. On a local installation use a tunnel, or leave webhooks off and refresh by hand.

**Security.** Quarterstack checks GitHub's signature (HMAC-SHA256 over the exact request body) with `GITHUB_WEBHOOK_SECRET` before it reads anything else. A missing or wrong signature is answered with `401` and nothing is stored. Payloads over 1 MB are refused.

**Notifications.** With a webhook in place Quarterstack can also notify you: see [Notifications](notifications.md).

## What is stored, and where

- The token is encrypted with `ENCRYPTION_KEY` (AES-256-GCM) before it is saved. It is never returned by the API, never shown in the web app and never written to logs.
- It is decrypted only for the moment a request to GitHub is made.
- *Disconnect* deletes it. To also withdraw the permission at GitHub, remove the app under *GitHub → Settings → Applications*.
- Per repository Quarterstack stores the name, owner, visibility (private or public), archived flag and default branch, plus your project assignment.
- Per pull request and issue: number, title, author name, state, branch names (pull requests), labels, assignee names, link and dates. **Not** stored: descriptions, comments, diffs or code. Removing a repository or disconnecting the account deletes its copied pull requests and issues.

## GitHub Enterprise Server

Set `GITHUB_URL` (web address) and `GITHUB_API_URL` (usually `<address>/api/v3`). Sign-in and the GitHub connection both use them.

## When something goes wrong

| Message | Meaning |
| --- | --- |
| GitHub rejected the token, connect the account again | The token was revoked or is no longer valid. Use *Connect with GitHub* again. |
| The GitHub token has expired | GitHub told Quarterstack when the token ends (typical for GitHub Apps). Connect again. |
| GitHub refused the request (rate limit reached) | Wait a little and retry. |
| the repository no longer exists or this account lost access to it | Renamed, deleted or access lost. Remove it, or select it again under its new name. |
| the webhook signature does not match | The secret at GitHub differs from `GITHUB_WEBHOOK_SECRET`, or something between GitHub and Quarterstack changes the request body. Check the secret; set the content type to `application/json`. |
| GitHub webhooks are not switched on | `GITHUB_WEBHOOK_SECRET` is missing in the instance's configuration. |
| GitHub could not be reached | Network problem or wrong `GITHUB_API_URL`. |
| state mismatch | The sign-in took longer than 10 minutes or was started in another browser. Start again. |

## API

See [HTTP API](api.md), section GitHub.
