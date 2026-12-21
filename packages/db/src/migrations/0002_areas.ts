// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** User-defined areas ("Bereiche"); projects can belong to one. Nothing is seeded. */
export function areas(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("areas")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("slug", "text", (c) => c.notNull())
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("updated_at", ts, (c) => c.notNull())
        .addUniqueConstraint("areas_owner_slug", ["owner_id", "slug"])
        .execute();
      await db.schema.alterTable("projects").addColumn("area_id", "text", (c) => c.references("areas.id").onDelete("set null")).execute();
      await db.schema.createIndex("projects_owner_area").on("projects").columns(["owner_id", "area_id"]).execute();
    },
    async down(db: Kysely<unknown>) {
      await db.schema.dropIndex("projects_owner_area").execute();
      await db.schema.alterTable("projects").dropColumn("area_id").execute();
      await db.schema.dropTable("areas").execute();
    },
  };
}
