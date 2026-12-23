# Contributing

Thank you for wanting to help. Contributions come in as **pull requests**; only the maintainer ([@emeinardus](https://github.com/emeinardus)) merges into `main` and publishes versions.

1. For anything larger than a fix, open an issue first, so that nobody works for nothing.
2. Fork the repository and make a branch in your fork.
3. Open a pull request against `main`. The checks `test`, `docker` and `agreement` have to pass.

## Rules

- Accept the [contributor agreement](CLA.md) by ticking its box in the pull request. You keep the rights to your work; the project may also be offered under other licenses.
- Use Conventional Commits (`feat:`, `fix:`, `chore:` …).
- Code, comments and file names are in English; every source file starts with `// SPDX-License-Identifier: AGPL-3.0-only`.
- `pnpm build && pnpm test` must pass. Repository tests must pass on SQLite and PostgreSQL.
- What people notice is documented in English and German in [quarterstack-docs](https://github.com/emeinardus/quarterstack-docs), in a pull request of its own. German is not your language? Write the English part and say so.
- Nothing in the code is tailored to one person or vendor ([ADR 0002](docs/adr/0002-nothing-predefined.md)).

How the project is built: [Development](docs/development.md). Security problems: [Security policy](SECURITY.md).

## For the maintainer

`.github/rulesets` holds the rules for `main` and for version tags. GitHub does not read them from there: import them once under *Settings → Rules → Rulesets → New ruleset → Import a ruleset*.
