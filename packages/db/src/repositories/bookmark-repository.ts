// SPDX-License-Identifier: AGPL-3.0-only
import type { Bookmark, BookmarkId, BookmarkRepository, Page, PageRequest, UserId } from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { BookmarksTable } from "../schema";

const toBookmark = (r: Selectable<BookmarksTable>): Bookmark => ({
  id: r.id as BookmarkId,
  ownerId: r.owner_id as UserId,
  url: r.url,
  title: r.title,
  description: r.description,
  fetchedAt: r.fetched_at ? toDate(r.fetched_at) : null,
  fetchError: r.fetch_error,
  createdAt: toDate(r.created_at),
  updatedAt: toDate(r.updated_at),
});

export class SqlBookmarkRepository implements BookmarkRepository {
  constructor(private readonly db: Db) {}

  async findById(owner: UserId, id: BookmarkId): Promise<Bookmark | null> {
    const r = await this.db.kysely.selectFrom("bookmarks").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return r ? toBookmark(r) : null;
  }

  async findByUrl(owner: UserId, url: string): Promise<Bookmark | null> {
    const r = await this.db.kysely.selectFrom("bookmarks").selectAll().where("owner_id", "=", owner).where("url", "=", url).executeTakeFirst();
    return r ? toBookmark(r) : null;
  }

  async list(owner: UserId, page: PageRequest): Promise<Page<Bookmark>> {
    let q = this.db.kysely.selectFrom("bookmarks").selectAll().where("owner_id", "=", owner);
    if (page.cursor) q = q.where("id", "<", page.cursor);
    const rows = await q.orderBy("id", "desc").limit(page.limit + 1).execute();
    const items = rows.slice(0, page.limit).map(toBookmark);
    return { items, nextCursor: rows.length > page.limit ? items[items.length - 1]!.id : null };
  }

  async save(b: Bookmark): Promise<void> {
    const row = {
      id: b.id,
      owner_id: b.ownerId,
      url: b.url,
      title: b.title,
      description: b.description,
      fetched_at: b.fetchedAt ? this.db.ts(b.fetchedAt) : null,
      fetch_error: b.fetchError,
      created_at: this.db.ts(b.createdAt),
      updated_at: this.db.ts(b.updatedAt),
    };
    const { id: _id, owner_id: _o, url: _u, created_at: _c, ...changes } = row;
    await this.db.kysely.insertInto("bookmarks").values(row).onConflict((oc) => oc.column("id").doUpdateSet(changes)).execute();
  }

  async delete(owner: UserId, id: BookmarkId): Promise<void> {
    await this.db.kysely.deleteFrom("bookmarks").where("owner_id", "=", owner).where("id", "=", id).execute();
  }
}
