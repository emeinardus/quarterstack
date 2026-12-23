# Skills

A skill is a folder with a `SKILL.md` and, if you like, more files (scripts, references, templates). Quarterstack keeps skills in the Claude skill format in a **GitHub repository of yours**, keeps versions, and lets you edit them in the browser or pull and push them from the command line.

## The repository

The skills manager starts with choosing a repository. Without one nothing can be created or changed.

1. [Connect GitHub](github.md) if you have not yet. The *Skills* page takes you there and back.
2. Choose a repository from the list (it shows the ones the account may write to), or make one under *Create new*: name, owner (you or an organization), private or public. Private is the default.

From then on:

- **The repository is the source.** Every change in Quarterstack first becomes a commit on the default branch, authored by the connected account. If the commit fails, nothing changes in Quarterstack either.
- **Changes on GitHub are taken over** when you open the *Skills* page, press *Refresh*, save something, or use `qs skills list` and `qs skills pull`. Reviews use the state taken over last.
- **Folders.** Every folder with a `SKILL.md` is a skill, wherever it is in the repository (also `.claude/skills/…`). New skills go where most of them already are, otherwise to `skills/<name>/`. Quarterstack does not touch other files of the repository. Hidden files and links in a skill's folder stay there but are not shown.
- **Renaming** renames the folder too if it was called like the skill. **Deleting** deletes the folder; the history on GitHub keeps it.
- **Changed at the same time?** If the skill has changed on GitHub since you opened it, your change is refused with a note instead of overwriting the other one.
- **Folders that cannot be used** (invalid `SKILL.md`, too large, a name used twice) are listed with the reason. If the skill was valid before, its last valid state stays usable.
- **Another repository.** *Change* copies your skills into the new repository; the old one stays as it is. If both have a skill of the same name, the new repository's wins. Skills from before there was a repository are copied the same way when you first choose one.

**Permissions.** With an OAuth app the default `GITHUB_SCOPES=repo` is enough (`public_repo` for public repositories only). A GitHub App needs *Contents: read and write* and, to create repositories, *Administration: read and write*; it has to be installed for the repository. A protected branch that only takes pull requests does not work.

GitHub is supported today (GitHub Enterprise Server too). The connection sits behind an interface (`SkillHost`) so that other Git hosts can follow.

## The format

`SKILL.md` starts with a front matter block:

```
---
name: my-skill
description: Say what the skill does and when it should be used.
---

Instructions in Markdown …
```

The name and the description are **read from `SKILL.md`** and never typed twice. Quarterstack checks them every time you save, import or push:

| Rule | Result |
| --- | --- |
| `SKILL.md` exists at the top of the folder | error |
| `name`: lowercase letters, digits, hyphens, at most 64 characters, not containing `anthropic` or `claude` | error |
| `description`: not empty, at most 1,024 characters, no XML or HTML tags | error |
| File paths: relative, forward slashes, no `.` or `..`, no hidden parts (starting with a dot), no control characters or `< > : " \| ? *`, at most 200 characters, at most 8 levels deep, no two paths that differ only in case | error |
| A file that `SKILL.md` links to does not exist | warning (saved anyway) |

Errors stop the save and name the file; warnings are shown and the skill is saved.

## Limits

One file at most 1 MiB, one skill at most 8 MiB and 100 files, at most 50 versions per skill (the oldest are removed in Quarterstack, not on GitHub), at most 200 skills per repository, a ZIP at most 12 MiB. The API accepts bodies up to 12 MB on `/api/v1/skills`; every other endpoint stays at 1 MB.

## Versions

Every change that really differs from the current version creates a new one (saving identical content adds nothing). Each version can carry a note ("pushed", "imported", your own text).

- **Compare** shows which files were added, removed or changed between a version and the current one, and a line-by-line difference for text files.
- **Restore** does not rewind: it copies the old version as a new current version, so nothing is lost.

## In the web app

*More → Skills*: list with filter, new skill (name and description; a `SKILL.md` template is created), editor with a file list, add and remove files, a note per version, ZIP export, duplicate, delete, versions, and assignment to projects. Binary files are listed but not shown; they stay untouched when you save.

## ZIP import and export

Export gives a ZIP with one folder named after the skill, `SKILL.md` inside. Import accepts that layout, or a ZIP with `SKILL.md` at the top, or one single top folder. Hidden files and archive junk (`__MACOSX`, `.DS_Store`, …) are left out. The server checks the archive's index **before** unpacking: unsafe paths, links, too many or too large entries, or sizes that do not match are refused. With "replace" an existing skill of the same name gets a new version; without it, a name clash is refused (`409`).

## The working copy, and what never happens

The database holds a working copy of the skills and their latest versions, so that search, reviews and the web app need not ask GitHub every time. There is no other place to store them (no files, no S3). If you disconnect the GitHub account, the copy stays readable until you choose a repository again. Quarterstack never runs anything from a skill. Skills are private to their owner.

## Command line

Create a token under *More → Access tokens* (scope **skills** is enough), then:

```
qs login --url https://your-quarterstack --token qs_pat_…
qs skills list
qs skills pull my-skill --to ./my-skill        # [--version 3] [--force]
qs skills push ./my-skill                      # new skill, or a new version  [--no-replace]
qs skills check ./my-skill                     # offline check against the rules above
qs logout
```

`qs login` checks the token and saves address and token in `~/.config/quarterstack/credentials.json` (mode 600; `QS_CREDENTIALS` or `XDG_CONFIG_HOME` change the place). `QS_URL` and `QS_TOKEN` in the environment take precedence, which suits scripts and CI. `pull` refuses to write outside the target folder and writes files without the execute bit. `push` leaves out hidden files and links and says so.

## Access tokens

Personal access tokens look like `qs_pat_…`. Only a hash is stored; the token is shown once. A person may have 20 tokens, each with a name, a scope and an optional expiry (1–3,650 days). *Skills* reaches only `/api/v1/skills…`; *Everything* reaches all of your data. **No token can ever** create or delete tokens, sign in or out, or manage sessions; that needs the browser. Tokens need no CSRF header (they are not cookies). The list shows the first characters, the last use and the expiry; revoking takes effect immediately.
