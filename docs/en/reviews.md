# Claude reviews

Quarterstack can let **Claude review a pull request** with your own Claude subscription. You start a review with a click, read it in Quarterstack, and post it to the pull request on GitHub when you want. Nothing is posted by itself unless a rule says so.

Reviews are **off by default**. They need a server that keeps running (not a serverless platform), because a review takes minutes.

## Set up

1. **Create a token** for your Claude subscription on a machine where Claude Code is signed in: `claude setup-token`. Put it into `CLAUDE_CODE_OAUTH_TOKEN` (a secret; see [Configuration](configuration.md)). The token belongs to your subscription: reviews count against its usage limit.
2. **Choose a runner** with `REVIEW_RUNNER`:
   - `docker` (recommended): every review runs in a throwaway container. Build the image once with `docker build -t quarterstack-runner:1 docker/runner` (the server needs the `docker` command and access to the Docker daemon). Use `REVIEW_RUNNER_IMAGE` for another image name and `REVIEW_DOCKER_NETWORK` for a restricted network.
   - `local`: Quarterstack starts the `claude` program of the server machine (`REVIEW_CLAUDE_BIN`, default `claude`). It gets a clean environment (only the Claude token and a temporary home) and may only read files of the checkout. That is a rule of Claude Code; the process itself is **not isolated** from the server's file system. Use it for development or for code you trust.
   When Quarterstack itself runs in a container (the published image), the Docker daemon starts the review containers next to it and looks for their files on the host. So it needs three things, prepared as comments in `deploy/compose/compose.yaml`:
   - the Docker socket, and the group that may use it: `group_add` with the number from `stat -c %g /var/run/docker.sock`. **Whoever controls the socket controls the host**; use a socket proxy or leave reviews off if that is too much;
   - a directory of the host under the same path in the container, owned by uid 1000: `sudo install -d -o 1000 -g 1000 /srv/quarterstack-reviews`;
   - `REVIEW_WORK_DIR` with that path.

   Build the runner image on the host. `local` does not work in the published image, because Claude Code is not part of it.
3. Optional: `REVIEW_MODEL`, `REVIEW_MAX_TURNS` (30), `REVIEW_TIMEOUT_MIN` (15), `REVIEW_CONCURRENCY` (1).

*More → Reviews* shows whether the runner is ready and says what is missing if it is not. Only **admins** can start reviews: a review runs on the server of whoever runs the instance, with their Claude token (which belongs to one person's subscription) and with instructions the person starting it can write. The GitHub connection needs **write access** to post (see [GitHub](github.md)); starting and reading a review needs only read access.

## In the web app

*More → Reviews*.

- **Pull requests**: your open pull requests with the rule that fits and the newest review. **Start review** takes the pull request at its current commit; the commit is fixed at that moment. While it runs the card shows the step (reading the changes, fetching the code, Claude is reviewing). A new commit makes the card say so and offers *Review new state*.
- **View review**: summary and findings (*blocker* must be fixed, *hint* is worth a look, *nit* is minor), each with file and line. **Post to the pull request** (asks for confirmation) or **Copy as Markdown**.
- **Rules**: which pull requests are reviewed with which skill (below).

You get a notification (category *Review finished*) when a review is done.

## Rules

A rule has a name, a **repository pattern** (`owner/name`, `*` matches any text, case does not matter), a **target branch pattern** (`main`, `release/*`), a **skill**, and switches:

- *Active*;
- *Post finished review immediately* (otherwise you post by hand);
- *Request changes on blockers* (otherwise the review only comments).

The first active rule that fits a pull request counts. Without a rule you can still start a review: it uses the built-in default skill and is never posted by itself.

The **skill** is one of your own [skills](skills.md): its `SKILL.md` becomes the review instructions, and its text files are available to Claude under `.quarterstack/skill/`. The version at the time the review starts is used. The default skill covers correctness, security, data changes, tests and maintainability.

## What a review does

1. The diff of the pull request is read from GitHub (at most 2 MB; larger pull requests are refused with a clear message).
2. The code is checked out at the exact commit into a temporary directory, **cleaned** (below) and given `.quarterstack/pr.diff` and `pr.json`.
3. Claude Code runs there with `claude -p`, **read-only tools only** (`Read`, `Grep`, `Glob`), no questions, no MCP servers, no slash commands, and must answer in a fixed JSON form.
4. The answer is **checked** against that form. If it does not fit, the review fails (nothing is guessed or repaired).
5. The directory is deleted, also after a failure.

Reviews run one after the other (`REVIEW_CONCURRENCY` at the same time). If Claude's **usage limit** is reached, waiting reviews pause and continue by themselves when the limit resets (the page says until when). If the server stops, reviews that were running are marked as failed ("start it again"); waiting ones continue after the restart.

## What is posted

One **review** on the pull request, for the exact commit that was reviewed:

- the summary as text, with the commit and skill name;
- findings on lines that are part of the diff as **inline comments**; all others in the text;
- the event is `COMMENT`, or `REQUEST_CHANGES` if the rule says so and there is at least one blocker. **Quarterstack never approves, merges, edits or closes anything.**
- If GitHub refuses a line comment, the review is posted again with every finding in the text.

Posting is protected against double clicks: a review is posted once, and a second click returns the first result. Starting a review needs an `Idempotency-Key` header (the web app sends one per commit), and a second start for the same pull request and commit returns the existing review instead of running Claude again.

## Safety

A pull request is untrusted input: its code, its description and its files can try to steer Claude. Therefore:

- **Cleaned checkout.** Before Claude sees it, Quarterstack removes `.git`, every `.claude*` file or directory, `.mcp.json`, `CLAUDE.md` and `CLAUDE.local.md` at any depth (they would load settings, hooks, MCP servers or instructions), and **every symbolic link and special file** (so nothing can point outside). Links are never followed. A test checks this with a hostile repository.
- **Read-only Claude.** Only the tools `Read`, `Grep` and `Glob` exist, and only for files in the checkout; everything else is refused without asking. This was checked with the Claude Code version the runner image pins. With another version (`CLAUDE_CODE_VERSION`, or your own `claude` with the `local` runner), check it again. The fixed instructions tell Claude to treat repository text as data.
- **Docker runner.** Throwaway container (`--rm`), checkout mounted read-only, read-only file system, all capabilities dropped, no new privileges, limited memory, processes and CPU, unprivileged user. No Docker socket, no Quarterstack code and no secrets inside.
- **Secrets stay apart.** The GitHub token is used by the server only (to read, to fetch the code via git's environment, and to post); it is never given to the review. The Claude token is given to the Claude program only, through its environment, never on a command line. Error messages and reports are cleaned of token-like text. A report that contains the Claude token itself, also in a common encoding, is thrown away and the review fails with a warning. That is a last check, not a guarantee: text can be disguised in other ways.
- **Output is data.** Findings are posted as plain review text and are limited in number and length.
- With `REVIEW_DOCKER_NETWORK` you can run the container in a network that only reaches Claude's API.

The only request that changes anything on GitHub is `POST /repos/{owner}/{repo}/pulls/{n}/reviews`; a test fails if the code sends anything else that writes.

## Not included yet

- Progress is read by polling every few seconds (no live stream).
- Quarterstack cannot see when the Claude token expires; if Claude rejects it, the review fails with a message saying so.
- Release notes written by Claude and reviews that start automatically when a pull request opens.

## API

See [API](api.md), the rows starting with `/reviews`.
