# ADR 0004: Skills live in a Git repository of the person

Status: accepted (2026-12-22)

## Context

Skills are folders of text files that people also use outside Quarterstack. Whoever uses Quarterstack has a Git host, repositories are free there, and history, sharing and backup come with them. A store of our own (database, files, S3) would be one more place to keep in step.

## Decision

- The skills manager works only with a repository, chosen from the connected account or created from Quarterstack.
- The repository is the source. A change is a commit first; the database follows. It keeps a working copy with the latest versions for search, reviews and offline reading, and can be rebuilt from the repository.
- Commits go through the host's API, all files of a change in one commit, never forced. If the branch moved, the new state is read first and the change is tried again; a skill that changed in the meantime is not overwritten.
- The host sits behind the port `SkillHost`. GitHub is the adapter that ships.

## Consequences

- Without a connected GitHub account there is no skills manager until another adapter exists.
- Creating or changing a skill needs the host to be reachable; reading does not.
- Protected branches that only take pull requests cannot be used.
