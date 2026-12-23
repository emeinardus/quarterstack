// SPDX-License-Identifier: AGPL-3.0-only
import { extractLinks, extractTags, titleKey } from "@quarterstack/core";
import { sql, type Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Daily notes, links and tags between notes, the inbox and bookmarks. */
export function knowledge(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema.alterTable("notes").addColumn("title_key", "text", (c) => c.notNull().defaultTo("")).execute();
      await db.schema.alterTable("notes").addColumn("daily_date", "text").execute();
      // One daily note per person and day; notes that are not daily notes have no date, and empty values never collide.
      await db.schema.createIndex("notes_owner_daily").on("notes").columns(["owner_id", "daily_date"]).unique().execute();
      await db.schema.createIndex("notes_owner_title").on("notes").columns(["owner_id", "title_key"]).execute();

      await db.schema
        .createTable("note_links")
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("note_id", "text", (c) => c.notNull().references("notes.id").onDelete("cascade"))
        .addColumn("target_title", "text", (c) => c.notNull())
        .addColumn("target_key", "text", (c) => c.notNull())
        .addPrimaryKeyConstraint("note_links_pk", ["note_id", "target_key"])
        .execute();
      await db.schema.createIndex("note_links_target").on("note_links").columns(["owner_id", "target_key"]).execute();

      await db.schema
        .createTable("note_tags")
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("note_id", "text", (c) => c.notNull().references("notes.id").onDelete("cascade"))
        .addColumn("tag", "text", (c) => c.notNull())
        .addPrimaryKeyConstraint("note_tags_pk", ["note_id", "tag"])
        .execute();
      await db.schema.createIndex("note_tags_tag").on("note_tags").columns(["owner_id", "tag"]).execute();

      await db.schema
        .createTable("inbox_items")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("kind", "text", (c) => c.notNull())
        .addColumn("text", "text", (c) => c.notNull())
        .addColumn("url", "text")
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("handled_at", ts)
        .addColumn("handled_as", "text")
        .addColumn("target_id", "text")
        .execute();
      await db.schema.createIndex("inbox_owner_created").on("inbox_items").columns(["owner_id", "id"]).execute();

      await db.schema
        .createTable("bookmarks")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("url", "text", (c) => c.notNull())
        .addColumn("title", "text", (c) => c.notNull())
        .addColumn("description", "text")
        .addColumn("fetched_at", ts)
        .addColumn("fetch_error", "text")
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("updated_at", ts, (c) => c.notNull())
        .addUniqueConstraint("bookmarks_owner_url", ["owner_id", "url"])
        .execute();

      // Notes that already exist get their title key, links and tags.
      const notes = await sql<{ id: string; owner_id: string; title: string; body: string }>`select id, owner_id, title, body from notes`.execute(db);
      for (const n of notes.rows) {
        await sql`update notes set title_key = ${titleKey(n.title)} where id = ${n.id}`.execute(db);
        for (const l of extractLinks(n.body)) await sql`insert into note_links (owner_id, note_id, target_title, target_key) values (${n.owner_id}, ${n.id}, ${l.title}, ${l.key})`.execute(db);
        for (const t of extractTags(n.body)) await sql`insert into note_tags (owner_id, note_id, tag) values (${n.owner_id}, ${n.id}, ${t})`.execute(db);
      }
    },
    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("bookmarks").execute();
      await db.schema.dropTable("inbox_items").execute();
      await db.schema.dropTable("note_tags").execute();
      await db.schema.dropTable("note_links").execute();
      await db.schema.dropIndex("notes_owner_title").execute();
      await db.schema.dropIndex("notes_owner_daily").execute();
      await db.schema.alterTable("notes").dropColumn("daily_date").execute();
      await db.schema.alterTable("notes").dropColumn("title_key").execute();
    },
  };
}
