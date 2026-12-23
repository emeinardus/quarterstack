# Releases

Quarterstack shows, for every repository you track, what has happened since the last release, suggests the next version, helps with the release notes and creates the release on GitHub as a **draft** or **published**. Nothing is stored in Quarterstack: GitHub is the source of truth.

## In the web app

*More → Releases*. Every tracked repository (see [GitHub](github.md)) is a card. The cards fill in one after another while the page loads.

- **Last release** and its date, and how many commits on the default branch came **after** it.
- **Suggested version** (below), with the numbers behind it. You can change it freely.
- **Drafts** that exist on GitHub, each with a *Publish* button.
- **Prepare release** opens the form: tag/version, target branch (default: the repository's default branch), title (empty = tag), release notes, *pre-release*, *mark as latest*.
- **Generate notes from GitHub** fills the notes with the merged pull requests since the previous release (GitHub's *generate notes* function). You can edit the text.
- **Save as draft** creates a draft on GitHub; **Publish** creates the tag and the published release. **Nothing happens on GitHub before you press one of the two buttons.** Publishing asks for confirmation first.

Filters: by account or organization, and *only with new commits*. Archived repositories are left out.

## Version suggestion

From the commit messages since the last release, by the [Conventional Commits](https://www.conventionalcommits.org/) rules:

| Commit | Bump |
| --- | --- |
| `type!:` or a `BREAKING CHANGE:` line in the body | major |
| `feat:` (also `feat(scope):`) | minor |
| anything else (`fix:`, `chore:`, merge commits, …) | patch |

The biggest bump wins. The prefix of the last tag is kept (`v1.2.3` → `v1.3.0`, `1.2.3` → `1.3.0`). Without any release yet the suggestion is `v0.1.0`. With no new commits there is no suggestion, and if the last tag is not a version number (`2024-spring`) you type the version yourself. The suggestion reads at most the latest 100 commits.

## Safety checks

Before anything is written, Quarterstack checks that

- the **tag is free**: no tag with that name and no release (not even a draft) for it;
- the **target branch exists**;
- the names are valid (tags: letters, digits and `. _ / + -`, up to 100 characters; no `..`, no spaces) and the repository is not archived.

Publishing a draft checks again that its tag is still free.

## Double clicks and retries

Publishing needs an **`Idempotency-Key`** header (the web app sends one per submission). A repeated request with the same key returns the **first answer** (status `200` and the header `Idempotent-Replayed: true`) and creates nothing new. The same key for a different request (another tag, text or draft instead of published) is refused (`409`); a request that is still running is answered with `409`. Different keys for the same tag at the same time cannot create two releases either. Keys are kept for 7 days. A failed request frees its key, so you can repeat it.

## GitHub permissions

Creating a release needs **write access**: with the OAuth app, the `repo` scope (the default of `GITHUB_SCOPES`) and a write role on the repository; with a GitHub App, *Contents: read and write*. Without it Quarterstack says so (`403`) and changes nothing. The only requests that change anything on GitHub are:

| Request | When |
| --- | --- |
| `POST /repos/{owner}/{repo}/releases` | *Save as draft* and *Publish* in the form |
| `PATCH /repos/{owner}/{repo}/releases/{id}` | *Publish* on a draft (sets `draft: false`) |
| `POST /repos/{owner}/{repo}/releases/generate-notes` | *Generate notes* (writes nothing) |

A test fails if the code sends any other changing request.

## Not included yet

Writing the notes with Claude (needs the review runner, a later part of this sprint) and releases across several GitHub accounts in one list beyond the filter above.
