# GitHub connection

Connect one or more GitHub accounts, choose which repositories Quarterdeck tracks and assign them to your projects. In this version Quarterdeck only **reads** repository names and settings. Pull requests, issues and webhooks follow in later versions.

## 1. Create an OAuth app at GitHub

At GitHub: *Settings → Developer settings → OAuth Apps → New OAuth App*.

| Field | Value |
| --- | --- |
| Homepage URL | your `QD_PUBLIC_URL` |
| Authorization callback URL | `<API address>/v1/auth/github/callback` (the same address as for GitHub sign-in) |

Then set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` (see [Configuration](configuration.md)). Without them the GitHub page only explains what is missing. One OAuth app serves sign-in and the GitHub connection.

## 2. Permissions

Quarterdeck asks GitHub for the permissions in `GITHUB_SCOPES`. The default is `repo`, which is what GitHub requires to list **private** repositories. GitHub's `repo` permission is broad (it also allows writing); in this version Quarterdeck only reads. If you only need public repositories, set `GITHUB_SCOPES=public_repo`.

`GITHUB_AUTH_MODE=oauth` (default) is the supported mode. `app` (GitHub App) is accepted by the configuration but not supported for connecting yet.

## 3. Connect and choose repositories

Web app: *More → GitHub*.

1. **Connect with GitHub.** GitHub asks for your consent and sends you back. The account then appears under *Accounts*.
2. **Choose repositories.** Lists every repository the account can see (up to 1,000), grouped by account or organization. Type to filter. Select up to 50 at a time and confirm. Repositories that are already selected are marked.
3. **Assign to a project.** Each selected repository has a project menu. A repository belongs to at most one project; a project can have several repositories. Deleting a project only detaches its repositories.
4. **Remove.** *Remove* stops tracking a repository. *Disconnect* deletes the stored token and the repositories chosen through that account.

**More than one account** (for example private and an organization's): connect each one in turn. GitHub always connects the account that is signed in at github.com at that moment, so switch accounts there first. Connecting the same account again replaces its token instead of adding a second entry.

## What is stored, and where

- The token is encrypted with `ENCRYPTION_KEY` (AES-256-GCM) before it is saved. It is never returned by the API, never shown in the web app and never written to logs.
- It is decrypted only for the moment a request to GitHub is made.
- *Disconnect* deletes it. To also withdraw the permission at GitHub, remove the app under *GitHub → Settings → Applications*.
- Per repository Quarterdeck stores the name, owner, visibility (private or public), archived flag and default branch, plus your project assignment.

## GitHub Enterprise Server

Set `GITHUB_URL` (web address) and `GITHUB_API_URL` (usually `<address>/api/v3`). Sign-in and the GitHub connection both use them.

## When something goes wrong

| Message | Meaning |
| --- | --- |
| GitHub rejected the token, connect the account again | The token was revoked or is no longer valid. Use *Connect with GitHub* again. |
| The GitHub token has expired | GitHub told Quarterdeck when the token ends (typical for GitHub Apps). Connect again. |
| GitHub refused the request (rate limit reached) | Wait a little and retry. |
| GitHub could not be reached | Network problem or wrong `GITHUB_API_URL`. |
| state mismatch | The sign-in took longer than 10 minutes or was started in another browser. Start again. |

## API

See [HTTP API](api.md), section GitHub.
