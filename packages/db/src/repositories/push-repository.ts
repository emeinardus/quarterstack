// SPDX-License-Identifier: AGPL-3.0-only
import { sql, type Selectable } from "kysely";
import type { PushSubscription, PushSubscriptionId, PushSubscriptionRepository, UserId } from "@quarterstack/core";
import { toDate, type Db } from "../connection";
import type { PushSubscriptionsTable } from "../schema";

const toSubscription = (r: Selectable<PushSubscriptionsTable>): PushSubscription => ({
  id: r.id as PushSubscriptionId,
  userId: r.user_id as UserId,
  endpoint: r.endpoint,
  p256dh: r.p256dh,
  auth: r.auth,
  userAgent: r.user_agent,
  createdAt: toDate(r.created_at),
  lastSuccessAt: r.last_success_at ? toDate(r.last_success_at) : null,
  failures: Number(r.failures),
});

export class SqlPushSubscriptionRepository implements PushSubscriptionRepository {
  constructor(private readonly db: Db) {}

  async upsert(s: PushSubscription): Promise<PushSubscription> {
    await this.db.kysely
      .insertInto("push_subscriptions")
      .values({
        id: s.id, user_id: s.userId, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth, user_agent: s.userAgent,
        created_at: this.db.ts(s.createdAt), last_success_at: s.lastSuccessAt ? this.db.ts(s.lastSuccessAt) : null, failures: 0,
      })
      .onConflict((oc) => oc.columns(["user_id", "endpoint"]).doUpdateSet({ p256dh: s.p256dh, auth: s.auth, user_agent: s.userAgent, failures: 0 }))
      .execute();
    return (await this.findByEndpoint(s.userId, s.endpoint))!;
  }

  async listForUser(owner: UserId): Promise<PushSubscription[]> {
    const rows = await this.db.kysely.selectFrom("push_subscriptions").selectAll().where("user_id", "=", owner).orderBy("created_at", "asc").orderBy("id", "asc").execute();
    return rows.map(toSubscription);
  }

  async count(owner: UserId): Promise<number> {
    const r = await this.db.kysely.selectFrom("push_subscriptions").select((eb) => eb.fn.countAll().as("n")).where("user_id", "=", owner).executeTakeFirst();
    return Number(r?.n ?? 0);
  }

  async findByEndpoint(owner: UserId, endpoint: string): Promise<PushSubscription | null> {
    const r = await this.db.kysely.selectFrom("push_subscriptions").selectAll().where("user_id", "=", owner).where("endpoint", "=", endpoint).executeTakeFirst();
    return r ? toSubscription(r) : null;
  }

  async delete(owner: UserId, id: PushSubscriptionId): Promise<boolean> {
    const r = await this.db.kysely.deleteFrom("push_subscriptions").where("user_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return Number(r.numDeletedRows ?? 0) > 0;
  }

  async deleteById(id: PushSubscriptionId): Promise<void> {
    await this.db.kysely.deleteFrom("push_subscriptions").where("id", "=", id).execute();
  }

  async recordSuccess(id: PushSubscriptionId, at: Date): Promise<void> {
    await this.db.kysely.updateTable("push_subscriptions").set({ last_success_at: this.db.ts(at), failures: 0 }).where("id", "=", id).execute();
  }

  async recordFailure(id: PushSubscriptionId): Promise<number> {
    await this.db.kysely.updateTable("push_subscriptions").set({ failures: sql<number>`failures + 1` }).where("id", "=", id).execute();
    const r = await this.db.kysely.selectFrom("push_subscriptions").select("failures").where("id", "=", id).executeTakeFirst();
    return Number(r?.failures ?? 0);
  }
}
