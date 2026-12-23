// SPDX-License-Identifier: AGPL-3.0-only
import type { Note, NoteFilter, NoteId, NoteRepository, Page, PageRequest, ProjectId, UserId } from "@quarterstack/core";
import { titleKey } from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { NotesTable } from "../schema";

export class SqlNoteRepository implements NoteRepository {
  constructor(private readonly db: Db) {}

  async findById(owner: UserId, id: NoteId): Promise<Note | null> {
    const row = await this.db.kysely.selectFrom("notes").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return row ? (await this.withTags(owner, [row]))[0]! : null;
  }

  async list(owner: UserId, filter: NoteFilter, page: PageRequest): Promise<Page<Note>> {
    let q = this.db.kysely.selectFrom("notes").selectAll().where("owner_id", "=", owner);
    if (filter.projectId) q = q.where("project_id", "=", filter.projectId);
    if (filter.tag) q = q.where("id", "in", this.db.kysely.selectFrom("note_tags").select("note_id").where("owner_id", "=", owner).where("tag", "=", filter.tag));
    if (filter.daily === "only") q = q.where("daily_date", "is not", null);
    if (filter.daily === "exclude") q = q.where("daily_date", "is", null);
    if (page.cursor) q = q.where("id", "<", page.cursor);
    const rows = await q.orderBy("id", "desc").limit(page.limit + 1).execute();
    const items = await this.withTags(owner, rows.slice(0, page.limit));
    return { items, nextCursor: rows.length > page.limit ? items[items.length - 1]!.id : null };
  }

  async save(n: Note): Promise<void> {
    const row = {
      id: n.id,
      owner_id: n.ownerId,
      project_id: n.projectId,
      title: n.title,
      title_key: titleKey(n.title),
      body: n.body,
      daily_date: n.dailyDate,
      created_at: this.db.ts(n.createdAt),
      updated_at: this.db.ts(n.updatedAt),
    };
    const { id: _id, owner_id: _owner, created_at: _created, daily_date: _daily, ...changes } = row;
    await this.db.kysely.insertInto("notes").values(row).onConflict((oc) => oc.column("id").doUpdateSet(changes)).execute();
  }

  async delete(owner: UserId, id: NoteId): Promise<void> {
    await this.db.kysely.deleteFrom("notes").where("owner_id", "=", owner).where("id", "=", id).execute();
  }

  async findByTitleKey(owner: UserId, key: string): Promise<Note | null> {
    const row = await this.db.kysely.selectFrom("notes").selectAll().where("owner_id", "=", owner).where("title_key", "=", key).orderBy("id", "asc").limit(1).executeTakeFirst();
    return row ? (await this.withTags(owner, [row]))[0]! : null;
  }

  async countByTitleKey(owner: UserId, key: string): Promise<number> {
    const r = await this.db.kysely.selectFrom("notes").select((eb) => eb.fn.countAll<number>().as("n")).where("owner_id", "=", owner).where("title_key", "=", key).executeTakeFirstOrThrow();
    return Number(r.n);
  }

  async findDaily(owner: UserId, date: string): Promise<Note | null> {
    const row = await this.db.kysely.selectFrom("notes").selectAll().where("owner_id", "=", owner).where("daily_date", "=", date).executeTakeFirst();
    return row ? (await this.withTags(owner, [row]))[0]! : null;
  }

  async setDerived(owner: UserId, id: NoteId, d: { links: { title: string; key: string }[]; tags: string[] }): Promise<void> {
    await this.db.kysely.transaction().execute(async (trx) => {
      await trx.deleteFrom("note_links").where("note_id", "=", id).execute();
      await trx.deleteFrom("note_tags").where("note_id", "=", id).execute();
      if (d.links.length) await trx.insertInto("note_links").values(d.links.map((l) => ({ owner_id: owner, note_id: id, target_title: l.title, target_key: l.key }))).execute();
      if (d.tags.length) await trx.insertInto("note_tags").values(d.tags.map((tag) => ({ owner_id: owner, note_id: id, tag }))).execute();
    });
  }

  async linksFrom(owner: UserId, id: NoteId): Promise<{ title: string; key: string }[]> {
    const rows = await this.db.kysely.selectFrom("note_links").select(["target_title", "target_key"]).where("owner_id", "=", owner).where("note_id", "=", id).orderBy("target_key").execute();
    return rows.map((r) => ({ title: r.target_title, key: r.target_key }));
  }

  async linksTo(owner: UserId, key: string, limit: number): Promise<Note[]> {
    const rows = await this.db.kysely
      .selectFrom("notes")
      .selectAll()
      .where("owner_id", "=", owner)
      .where("id", "in", this.db.kysely.selectFrom("note_links").select("note_id").where("owner_id", "=", owner).where("target_key", "=", key))
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return this.withTags(owner, rows);
  }

  async tags(owner: UserId): Promise<{ tag: string; count: number }[]> {
    const rows = await this.db.kysely
      .selectFrom("note_tags")
      .select(["tag", (eb) => eb.fn.countAll<number>().as("count")])
      .where("owner_id", "=", owner)
      .groupBy("tag")
      .orderBy("count", "desc")
      .orderBy("tag", "asc")
      .execute();
    return rows.map((r) => ({ tag: r.tag, count: Number(r.count) }));
  }

  private async withTags(owner: UserId, rows: Selectable<NotesTable>[]): Promise<Note[]> {
    if (rows.length === 0) return [];
    const tags = await this.db.kysely.selectFrom("note_tags").select(["note_id", "tag"]).where("owner_id", "=", owner).where("note_id", "in", rows.map((r) => r.id)).orderBy("tag").execute();
    const by = new Map<string, string[]>();
    for (const t of tags) by.set(t.note_id, [...(by.get(t.note_id) ?? []), t.tag]);
    return rows.map((r) => toNote(r, by.get(r.id) ?? []));
  }
}

function toNote(r: Selectable<NotesTable>, tags: string[]): Note {
  return {
    id: r.id as NoteId,
    ownerId: r.owner_id as UserId,
    projectId: r.project_id as ProjectId | null,
    title: r.title,
    body: r.body,
    tags,
    dailyDate: r.daily_date,
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
  };
}
