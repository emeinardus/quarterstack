// SPDX-License-Identifier: AGPL-3.0-only
import type { InboxFilter, InboxItem, InboxItemId, InboxKind, InboxOutcome, InboxRepository, UserId } from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { InboxItemsTable } from "../schema";

const toItem = (r: Selectable<InboxItemsTable>): InboxItem => ({
  id: r.id as InboxItemId,
  ownerId: r.owner_id as UserId,
  kind: r.kind as InboxKind,
  text: r.text,
  url: r.url,
  createdAt: toDate(r.created_at),
  handledAt: r.handled_at ? toDate(r.handled_at) : null,
  handledAs: r.handled_as as InboxOutcome | null,
  targetId: r.target_id,
});

export class SqlInboxRepository implements InboxRepository {
  constructor(private readonly db: Db) {}

  async insert(i: InboxItem): Promise<void> {
    await this.db.kysely
      .insertInto("inbox_items")
      .values({ id: i.id, owner_id: i.ownerId, kind: i.kind, text: i.text, url: i.url, created_at: this.db.ts(i.createdAt), handled_at: null, handled_as: null, target_id: null })
      .execute();
  }

  async findById(owner: UserId, id: InboxItemId): Promise<InboxItem | null> {
    const r = await this.db.kysely.selectFrom("inbox_items").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return r ? toItem(r) : null;
  }

  async list(owner: UserId, filter: InboxFilter, limit: number): Promise<InboxItem[]> {
    let q = this.db.kysely.selectFrom("inbox_items").selectAll().where("owner_id", "=", owner);
    q = filter.open ? q.where("handled_at", "is", null) : q.where("handled_at", "is not", null);
    return (await q.orderBy("id", "desc").limit(limit).execute()).map(toItem);
  }

  async countOpen(owner: UserId): Promise<number> {
    const r = await this.db.kysely.selectFrom("inbox_items").select((eb) => eb.fn.countAll<number>().as("n")).where("owner_id", "=", owner).where("handled_at", "is", null).executeTakeFirstOrThrow();
    return Number(r.n);
  }

  async markHandled(owner: UserId, id: InboxItemId, outcome: InboxOutcome, targetId: string | null, at: Date): Promise<void> {
    await this.db.kysely.updateTable("inbox_items").set({ handled_at: this.db.ts(at), handled_as: outcome, target_id: targetId }).where("owner_id", "=", owner).where("id", "=", id).execute();
  }

  async delete(owner: UserId, id: InboxItemId): Promise<void> {
    await this.db.kysely.deleteFrom("inbox_items").where("owner_id", "=", owner).where("id", "=", id).execute();
  }
}
