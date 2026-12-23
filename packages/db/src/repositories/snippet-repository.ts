// SPDX-License-Identifier: AGPL-3.0-only
import type { ProjectId, Snippet, SnippetId, SnippetRepository, UserId } from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { SnippetsTable } from "../schema";

const toSnippet = (r: Selectable<SnippetsTable>): Snippet => ({
  id: r.id as SnippetId,
  ownerId: r.owner_id as UserId,
  title: r.title,
  command: r.command,
  projectId: r.project_id as ProjectId | null,
  createdAt: toDate(r.created_at),
  updatedAt: toDate(r.updated_at),
});

export class SqlSnippetRepository implements SnippetRepository {
  constructor(private readonly db: Db) {}

  async findById(owner: UserId, id: SnippetId): Promise<Snippet | null> {
    const r = await this.db.kysely.selectFrom("snippets").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return r ? toSnippet(r) : null;
  }

  async list(owner: UserId, limit: number): Promise<Snippet[]> {
    const rows = await this.db.kysely.selectFrom("snippets").selectAll().where("owner_id", "=", owner).orderBy("title").orderBy("id").limit(limit).execute();
    return rows.map(toSnippet);
  }

  async save(s: Snippet): Promise<void> {
    const changes = { title: s.title, command: s.command, project_id: s.projectId, updated_at: this.db.ts(s.updatedAt) };
    await this.db.kysely
      .insertInto("snippets")
      .values({ id: s.id, owner_id: s.ownerId, created_at: this.db.ts(s.createdAt), ...changes })
      .onConflict((oc) => oc.column("id").doUpdateSet(changes))
      .execute();
  }

  async delete(owner: UserId, id: SnippetId): Promise<void> {
    await this.db.kysely.deleteFrom("snippets").where("owner_id", "=", owner).where("id", "=", id).execute();
  }
}
