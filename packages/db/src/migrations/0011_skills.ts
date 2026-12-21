// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/**
 * Skills (folders with a SKILL.md), their versions and files. File contents are kept once per person and
 * hash, as base64 text so that every database stores them the same way, and are shared between versions.
 */
export function skills(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("skills")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("description", "text", (c) => c.notNull())
        .addColumn("version", "integer", (c) => c.notNull())
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("updated_at", ts, (c) => c.notNull())
        .execute();
      await db.schema.createIndex("skills_owner_name").on("skills").columns(["owner_id", "name"]).unique().execute();

      await db.schema
        .createTable("skill_versions")
        .addColumn("skill_id", "text", (c) => c.notNull().references("skills.id").onDelete("cascade"))
        .addColumn("number", "integer", (c) => c.notNull())
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("description", "text", (c) => c.notNull())
        .addColumn("label", "text")
        .addColumn("created_at", ts, (c) => c.notNull())
        .addPrimaryKeyConstraint("skill_versions_pk", ["skill_id", "number"])
        .execute();

      await db.schema
        .createTable("skill_files")
        .addColumn("skill_id", "text", (c) => c.notNull().references("skills.id").onDelete("cascade"))
        .addColumn("version", "integer", (c) => c.notNull())
        .addColumn("path", "text", (c) => c.notNull())
        .addColumn("sha256", "text", (c) => c.notNull())
        .addColumn("size", "integer", (c) => c.notNull())
        .addPrimaryKeyConstraint("skill_files_pk", ["skill_id", "version", "path"])
        .execute();
      await db.schema.createIndex("skill_files_sha").on("skill_files").column("sha256").execute();

      await db.schema
        .createTable("skill_contents")
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("sha256", "text", (c) => c.notNull())
        .addColumn("data", "text", (c) => c.notNull())
        .addPrimaryKeyConstraint("skill_contents_pk", ["owner_id", "sha256"])
        .execute();

      await db.schema
        .createTable("skill_projects")
        .addColumn("skill_id", "text", (c) => c.notNull().references("skills.id").onDelete("cascade"))
        .addColumn("project_id", "text", (c) => c.notNull().references("projects.id").onDelete("cascade"))
        .addPrimaryKeyConstraint("skill_projects_pk", ["skill_id", "project_id"])
        .execute();
      await db.schema.createIndex("skill_projects_project").on("skill_projects").column("project_id").execute();
    },
  };
}
