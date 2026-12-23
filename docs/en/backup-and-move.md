# Backup and moving to another database

`qs db export` writes **all data** of the instance into one file; `qs db import` loads such a file into an empty database. Use it for backups and to move between databases, for example from SQLite to PostgreSQL, or from a self-hosted PostgreSQL to Neon.

Only your own data, readable without Quarterstack: [Export your data](account.md#export-your-data).

## Export

```
qs db export                      # quarterstack-export-YYYY-MM-DD.ndjson
qs db export --out backup.ndjson
```

Run it where `quarterstack.env` is (in Docker: `docker compose run --rm quarterstack qs db export --out /data/backup.ndjson`). It never overwrites a file and creates it with **mode 600**.

The file has one JSON line per row, after a header line with the format, the Quarterstack version, the database type and the list of applied migrations. It contains:

- everything you created: areas, projects, tasks, notes with links and tags, inbox, bookmarks, skills with all versions, search index, notification settings and inbox, digest settings;
- GitHub connections, tracked repositories and the pull requests and issues read so far, review rules and runs, cloud accounts and their readings, release actions;
- people and their sign-in data: **password hashes, access token hashes and the encrypted tokens** (GitHub, cloud accounts), push devices.

Not included: **sessions**. Everybody signs in again after a move.

> The file is as sensitive as `quarterstack.env`. Store it encrypted, do not email it, delete it after the move.

## Import

1. Install the **same Quarterstack version** as the one that wrote the file. An import needs identical migrations; otherwise it says so and stops.
2. Point `DATABASE_URL` at the new, **empty** database (SQLite file, PostgreSQL, Neon, Supabase, …) and keep the **same `ENCRYPTION_KEY`** and `SESSION_SECRET` if you can.
3. `qs db import backup.ndjson`. The schema is created automatically, then the rows are inserted in **one transaction**: either everything is imported or nothing.

The import refuses a database that already holds data, a file of another format or schema, rows of unknown tables or columns, and rows in the wrong order. Table and column names from the file are checked against the real schema before anything is inserted.

### The encryption key

Tokens in the file (GitHub, cloud accounts, the Claude token for reviews) are encrypted with `ENCRYPTION_KEY`. The header holds a short fingerprint of it. If the key on the target differs, the import still works and warns you: those tokens cannot be read then, and you connect GitHub and enter the credentials of your cloud accounts again (the accounts stay listed, with a note). Everything else is unaffected. With a different `SESSION_SECRET` nothing breaks; sessions are not moved anyway.

## Moving from SQLite to PostgreSQL

1. Stop the instance (or accept that changes made after the export are lost).
2. `qs db export --out move.ndjson`
3. Set `DATABASE_URL=postgres://…` in `quarterstack.env`, keep the keys.
4. `qs db import move.ndjson`, then start Quarterstack. Everybody signs in again.

The way back works the same way. Dates, numbers and text are the same in both databases, so nothing is converted.

## Backups

For SQLite, copying the database file while the instance is stopped is also a backup. For PostgreSQL, your provider's backups are the better tool. `qs db export` is the **portable** copy: it works the same everywhere, you can read it, and it is the only way between database types. Keep a copy of `quarterstack.env` (at least `ENCRYPTION_KEY`) next to it.

## Not included

- No export of a single person's data or a single project (the whole instance only).
- No scheduled backups; run the command from your own cron or timer.
- No merge into a database that already has data.
