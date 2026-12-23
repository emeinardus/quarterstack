// SPDX-License-Identifier: AGPL-3.0-only
import type { FocusRepository, Notification, NotificationId, UserId } from "@quarterstack/core";
import { toNotification } from "./notification-repository";
import { toDate, type Db } from "../connection";

export class SqlFocusRepository implements FocusRepository {
  constructor(private readonly db: Db) {}

  async until(owner: UserId): Promise<Date | null> {
    const r = await this.db.kysely.selectFrom("focus_blocks").select("until_at").where("user_id", "=", owner).executeTakeFirst();
    return r ? toDate(r.until_at) : null;
  }

  async set(owner: UserId, until: Date | null): Promise<void> {
    if (!until) {
      await this.db.kysely.deleteFrom("focus_blocks").where("user_id", "=", owner).execute();
      return;
    }
    const at = this.db.ts(until);
    await this.db.kysely.insertInto("focus_blocks").values({ user_id: owner, until_at: at }).onConflict((oc) => oc.column("user_id").doUpdateSet({ until_at: at })).execute();
  }

  async holdMail(owner: UserId, notificationId: NotificationId): Promise<void> {
    await this.db.kysely.insertInto("held_mails").values({ notification_id: notificationId, user_id: owner }).onConflict((oc) => oc.doNothing()).execute();
  }

  async held(owner: UserId): Promise<Notification[]> {
    const rows = await this.db.kysely
      .selectFrom("held_mails")
      .innerJoin("notifications", "notifications.id", "held_mails.notification_id")
      .selectAll("notifications")
      .where("held_mails.user_id", "=", owner)
      .orderBy("notifications.id")
      .execute();
    return rows.map(toNotification);
  }

  async takeHeld(notificationId: NotificationId): Promise<boolean> {
    const res = await this.db.kysely.deleteFrom("held_mails").where("notification_id", "=", notificationId).executeTakeFirst();
    return Number(res.numDeletedRows) > 0;
  }

  async ownersWithHeldMail(): Promise<UserId[]> {
    const rows = await this.db.kysely.selectFrom("held_mails").select("user_id").distinct().execute();
    return rows.map((r) => r.user_id as UserId);
  }
}
