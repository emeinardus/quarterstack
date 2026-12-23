// SPDX-License-Identifier: AGPL-3.0-only
import { snippet, type ProjectId, type SearchDocument, type SearchHit, type SearchIndex, type SearchKind, type UserId } from "@quarterstack/core";
import { sql } from "kysely";
import type { Db } from "../connection";

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Portable search: every term has to appear in the title or body (case-insensitive, substring).
 * Documents are normalised to lower case in the application, so umlauts behave the same on SQLite and
 * PostgreSQL. Title matches rank first, then the most recently changed. Good for personal-scale data;
 * a dedicated engine can replace it behind the SearchIndex port.
 */
export class SqlSearchIndex implements SearchIndex {
  constructor(private readonly db: Db) {}

  async upsert(owner: UserId, doc: SearchDocument): Promise<void> {
    const row = {
      owner_id: owner,
      kind: doc.kind,
      ref_id: doc.id,
      project_id: doc.projectId ?? null,
      title: doc.title,
      title_norm: doc.title.toLowerCase(),
      body: doc.body,
      norm: `${doc.title}\n${doc.body}`.toLowerCase(),
      updated_at: this.db.ts(new Date()),
    };
    const { kind: _k, ref_id: _r, owner_id: _o, ...changes } = row;
    await this.db.kysely
      .insertInto("search_index")
      .values(row)
      .onConflict((oc) => oc.columns(["kind", "ref_id"]).doUpdateSet(changes))
      .execute();
  }

  async remove(owner: UserId, kind: SearchKind, id: string): Promise<void> {
    await this.db.kysely.deleteFrom("search_index").where("owner_id", "=", owner).where("kind", "=", kind).where("ref_id", "=", id).execute();
  }

  async removeTasksOfProject(owner: UserId, projectId: ProjectId): Promise<void> {
    await this.db.kysely.deleteFrom("search_index").where("owner_id", "=", owner).where("kind", "=", "task").where("project_id", "=", projectId).execute();
  }

  async search(owner: UserId, terms: string[], options: { kinds?: SearchKind[]; limit: number }): Promise<SearchHit[]> {
    let q = this.db.kysely.selectFrom("search_index").select(["kind", "ref_id", "title", "title_norm", "body"]).where("owner_id", "=", owner);
    if (options.kinds?.length) q = q.where("kind", "in", options.kinds);
    for (const t of terms) q = q.where(sql<boolean>`norm like ${`%${escapeLike(t)}%`} escape '\\'`);
    const rows = await q.orderBy("updated_at", "desc").limit(options.limit * 3).execute();
    const inTitle = (r: { title_norm: string }) => terms.every((t) => r.title_norm.includes(t));
    const ranked = [...rows].sort((a, b) => Number(inTitle(b)) - Number(inTitle(a)));
    return ranked.slice(0, options.limit).map((r) => ({
      kind: r.kind as SearchKind,
      id: r.ref_id,
      title: r.title,
      snippet: snippet(r.body, terms),
    }));
  }
}
