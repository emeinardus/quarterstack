// SPDX-License-Identifier: AGPL-3.0-only
import type {
  EmailDelivery,
  Notification,
  NotificationCategory,
  NotificationChannel,
  NotificationId,
  NotificationListOptions,
  NotificationRepository,
  PreferenceRepository,
  StoredPreference,
  UserId,
} from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { NotificationsTable } from "../schema";

export const toNotification = (r: Selectable<NotificationsTable>): Notification => ({
  id: r.id as NotificationId,
  userId: r.user_id as UserId,
  category: r.category as NotificationCategory,
  title: r.title,
  body: r.body,
  link: r.link,
  dedupKey: r.dedup_key,
  inApp: r.in_app === 1,
  createdAt: toDate(r.created_at),
  readAt: r.read_at ? toDate(r.read_at) : null,
});

export class SqlNotificationRepository implements NotificationRepository {
  constructor(private readonly db: Db) {}

  async insert(n: Notification): Promise<boolean> {
    const r = await this.db.kysely
      .insertInto("notifications")
      .values({
        id: n.id, user_id: n.userId, category: n.category, title: n.title, body: n.body, link: n.link, dedup_key: n.dedupKey,
        in_app: n.inApp ? 1 : 0, created_at: this.db.ts(n.createdAt), read_at: n.readAt ? this.db.ts(n.readAt) : null,
      })
      .onConflict((oc) => oc.columns(["user_id", "dedup_key"]).doNothing())
      .executeTakeFirst();
    return Number(r.numInsertedOrUpdatedRows ?? 0) > 0;
  }

  async list(owner: UserId, o: NotificationListOptions): Promise<Notification[]> {
    let q = this.db.kysely.selectFrom("notifications").selectAll().where("user_id", "=", owner).where("in_app", "=", 1);
    if (o.unreadOnly) q = q.where("read_at", "is", null);
    return (await q.orderBy("created_at", "desc").orderBy("id", "desc").limit(o.limit).execute()).map(toNotification);
  }

  async unreadCount(owner: UserId): Promise<number> {
    const r = await this.db.kysely.selectFrom("notifications").select((eb) => eb.fn.countAll().as("n")).where("user_id", "=", owner).where("in_app", "=", 1).where("read_at", "is", null).executeTakeFirst();
    return Number(r?.n ?? 0);
  }

  async markRead(owner: UserId, ids: NotificationId[] | undefined, at: Date): Promise<void> {
    if (ids && ids.length === 0) return;
    let q = this.db.kysely.updateTable("notifications").set({ read_at: this.db.ts(at) }).where("user_id", "=", owner).where("read_at", "is", null);
    if (ids) q = q.where("id", "in", ids);
    await q.execute();
  }

  async recordDelivery(d: EmailDelivery): Promise<void> {
    await this.db.kysely.insertInto("email_deliveries").values({ id: d.id, notification_id: d.notificationId, user_id: d.userId, status: d.status, error: d.error, created_at: this.db.ts(d.createdAt) }).execute();
  }

  async listDeliveries(owner: UserId, limit: number) {
    const rows = await this.db.kysely
      .selectFrom("email_deliveries as d")
      .innerJoin("notifications as n", "n.id", "d.notification_id")
      .select(["d.id", "d.notification_id", "d.user_id", "d.status", "d.error", "d.created_at", "n.title"])
      .where("d.user_id", "=", owner)
      .orderBy("d.created_at", "desc")
      .orderBy("d.id", "desc")
      .limit(limit)
      .execute();
    return rows.map((r) => ({ id: r.id, notificationId: r.notification_id as NotificationId, userId: r.user_id as UserId, status: r.status as EmailDelivery["status"], error: r.error, createdAt: toDate(r.created_at), title: r.title }));
  }
}

export class SqlPreferenceRepository implements PreferenceRepository {
  constructor(private readonly db: Db) {}

  async list(owner: UserId): Promise<StoredPreference[]> {
    const rows = await this.db.kysely.selectFrom("notification_preferences").selectAll().where("user_id", "=", owner).execute();
    return rows.map((r) => ({ category: r.category as NotificationCategory, channel: r.channel as NotificationChannel, enabled: r.enabled === 1 }));
  }

  async set(owner: UserId, category: NotificationCategory, channel: NotificationChannel, enabled: boolean): Promise<void> {
    await this.db.kysely
      .insertInto("notification_preferences")
      .values({ user_id: owner, category, channel, enabled: enabled ? 1 : 0 })
      .onConflict((oc) => oc.columns(["user_id", "category", "channel"]).doUpdateSet({ enabled: enabled ? 1 : 0 }))
      .execute();
  }
}
