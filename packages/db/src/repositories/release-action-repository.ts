// SPDX-License-Identifier: AGPL-3.0-only
import type { ReleaseAction, ReleaseActionRepository, UserId } from "@quarterstack/core";
import { toDate, type Db } from "../connection";

export class SqlReleaseActionRepository implements ReleaseActionRepository {
  constructor(private readonly db: Db) {}

  async find(owner: UserId, key: string): Promise<ReleaseAction | null> {
    const r = await this.db.kysely.selectFrom("release_actions").selectAll().where("owner_id", "=", owner).where("key", "=", key).executeTakeFirst();
    return r ? { key: r.key, scope: r.scope, status: r.status === "done" ? "done" : "pending", response: r.response, createdAt: toDate(r.created_at) } : null;
  }

  async claim(owner: UserId, key: string, scope: string, now: Date): Promise<boolean> {
    const r = await this.db.kysely
      .insertInto("release_actions")
      .values({ owner_id: owner, key, scope, status: "pending", response: null, created_at: this.db.ts(now) })
      .onConflict((oc) => oc.columns(["owner_id", "key"]).doNothing())
      .executeTakeFirst();
    return Number(r.numInsertedOrUpdatedRows ?? 0) > 0;
  }

  async complete(owner: UserId, key: string, response: string): Promise<void> {
    await this.db.kysely.updateTable("release_actions").set({ status: "done", response }).where("owner_id", "=", owner).where("key", "=", key).execute();
  }

  async release(owner: UserId, key: string): Promise<void> {
    await this.db.kysely.deleteFrom("release_actions").where("owner_id", "=", owner).where("key", "=", key).execute();
  }

  async purge(before: Date): Promise<void> {
    await this.db.kysely.deleteFrom("release_actions").where("created_at", "<", this.db.ts(before)).execute();
  }
}
