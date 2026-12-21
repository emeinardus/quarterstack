# Skills

A skill is a folder with a `SKILL.md` and, if you like, more files (scripts, references, templates). Quarterdeck stores skills in the Claude skill format, keeps every version, and lets you edit them in the browser or pull and push them from the command line.

## The format

`SKILL.md` starts with a front matter block:

```
---
name: my-skill
description: Say what the skill does and when it should be used.
---

Instructions in Markdown …
```

The name and the description are **read from `SKILL.md`** and never typed twice. Quarterdeck checks them every time you save, import or push:

| Rule | Result |
| --- | --- |
| `SKILL.md` exists at the top of the folder | error |
| `name`: lowercase letters, digits, hyphens, at most 64 characters, not containing `anthropic` or `claude` | error |
| `description`: not empty, at most 1,024 characters, no XML or HTML tags | error |
| File paths: relative, forward slashes, no `.` or `..`, no hidden parts (starting with a dot), no control characters or `< > : " \| ? *`, at most 200 characters, at most 8 levels deep, no two paths that differ only in case | error |
| A file that `SKILL.md` links to does not exist | warning (saved anyway) |

Errors stop the save and name the file; warnings are shown and the skill is saved.

## Limits

One file at most 1 MiB, one skill at most 8 MiB and 100 files, at most 50 versions per skill (the oldest are removed), a ZIP at most 12 MiB. The API accepts bodies up to 12 MB on `/api/v1/skills`; every other endpoint stays at 1 MB.

## Versions

Every change that really differs from the current version creates a new one (saving identical content adds nothing). Each version can carry a note ("pushed", "imported", your own text).

- **Compare** shows which files were added, removed or changed between a version and the current one, and a line-by-line difference for text files.
- **Restore** does not rewind: it copies the old version as a new current version, so nothing is lost.

## In the web app

*More → Skills*: list with filter, new skill (name and description; a `SKILL.md` template is created), editor with a file list, add and remove files, a note per version, ZIP export, duplicate, delete, versions, and assignment to projects. Binary files are listed but not shown; they stay untouched when you save.

## ZIP import and export

Export gives a ZIP with one folder named after the skill, `SKILL.md` inside. Import accepts that layout, or a ZIP with `SKILL.md` at the top, or one single top folder. Hidden files and archive junk (`__MACOSX`, `.DS_Store`, …) are left out. The server checks the archive's index **before** unpacking: unsafe paths, links, too many or too large entries, or sizes that do not match are refused. With "replace" an existing skill of the same name gets a new version; without it, a name clash is refused (`409`).

## Where skills are stored, and what never happens

Skills live **in the database** (files deduplicated per owner by their SHA-256), not in the file store, so they work on platforms without a disk. Quarterdeck never runs anything from a skill. Skills are private to their owner.

## Command line

Create a token under *More → Access tokens* (scope **skills** is enough), then:

```
qd login --url https://your-quarterdeck --token qd_pat_…
qd skills list
qd skills pull my-skill --to ./my-skill        # [--version 3] [--force]
qd skills push ./my-skill                      # new skill, or a new version  [--no-replace]
qd skills check ./my-skill                     # offline check against the rules above
qd logout
```

`qd login` checks the token and saves address and token in `~/.config/quarterdeck/credentials.json` (mode 600; `QD_CREDENTIALS` or `XDG_CONFIG_HOME` change the place). `QD_URL` and `QD_TOKEN` in the environment take precedence, which suits scripts and CI. `pull` refuses to write outside the target folder and writes files without the execute bit. `push` leaves out hidden files and links and says so.

## Access tokens

Personal access tokens look like `qd_pat_…`. Only a hash is stored; the token is shown once. A person may have 20 tokens, each with a name, a scope and an optional expiry (1–3,650 days). *Skills* reaches only `/api/v1/skills…`; *Everything* reaches all of your data. **No token can ever** create or delete tokens, sign in or out, or manage sessions; that needs the browser. Tokens need no CSRF header (they are not cookies). The list shows the first characters, the last use and the expiry; revoking takes effect immediately.
