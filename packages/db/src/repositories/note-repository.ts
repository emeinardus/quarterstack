// SPDX-License-Identifier: AGPL-3.0-only
import type { Note, NoteFilter, NoteId, NoteRepository, Page, PageRequest, ProjectId, UserId } from "@quarterdeck/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { NotesTable } from "../schema";

export class SqlNoteRepository implements NoteRepository {
  constructor(private readonly db: Db) {}

  async findById(owner: UserId, id: NoteId): Promise<Note | null> {
    const row = await this.db.kysely.selectFrom("notes").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return row ? toNote(row) : null;
  }

  async list(owner: UserId, filter: NoteFilter, page: PageRequest): Promise<Page<Note>> {
    let q = this.db.kysely.selectFrom("notes").selectAll().where("owner_id", "=", owner);
    if (filter.projectId) q = q.where("project_id", "=", filter.projectId);
    if (page.cursor) q = q.where("id", "<", page.cursor);
    const rows = await q.orderBy("id", "desc").limit(page.limit + 1).execute();
    const items = rows.slice(0, page.limit).map(toNote);
    return { items, nextCursor: rows.length > page.limit ? items[items.length - 1]!.id : null };
  }

  async save(n: Note): Promise<void> {
    const row = {
      id: n.id,
      owner_id: n.ownerId,
      project_id: n.projectId,
      title: n.title,
      body: n.body,
      created_at: this.db.ts(n.createdAt),
      updated_at: this.db.ts(n.updatedAt),
    };
    const { id: _id, owner_id: _owner, created_at: _created, ...changes } = row;
    await this.db.kysely.insertInto("notes").values(row).onConflict((oc) => oc.column("id").doUpdateSet(changes)).execute();
  }

  async delete(owner: UserId, id: NoteId): Promise<void> {
    await this.db.kysely.deleteFrom("notes").where("owner_id", "=", owner).where("id", "=", id).execute();
  }
}

function toNote(r: Selectable<NotesTable>): Note {
  return {
    id: r.id as NoteId,
    ownerId: r.owner_id as UserId,
    projectId: r.project_id as ProjectId | null,
    title: r.title,
    body: r.body,
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
  };
}
