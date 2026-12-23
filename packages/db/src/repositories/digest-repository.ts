// SPDX-License-Identifier: AGPL-3.0-only
import type { DigestRepository, DigestSettings, UserId, Weekday } from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { DigestSettingsTable } from "../schema";

const toSettings = (r: Selectable<DigestSettingsTable>): DigestSettings => ({
  userId: r.user_id as UserId,
  enabled: r.enabled === 1,
  time: r.time,
  timezone: r.timezone,
  weekdays: r.weekdays.split(",").map(Number).filter((n) => n >= 1 && n <= 7) as Weekday[],
  updatedAt: toDate(r.updated_at),
});

export class SqlDigestRepository implements DigestRepository {
  constructor(private readonly db: Db) {}

  async find(owner: UserId): Promise<DigestSettings | null> {
    const row = await this.db.kysely.selectFrom("digest_settings").selectAll().where("user_id", "=", owner).executeTakeFirst();
    return row ? toSettings(row) : null;
  }

  async save(s: DigestSettings): Promise<void> {
    const values = { enabled: s.enabled ? 1 : 0, time: s.time, timezone: s.timezone, weekdays: s.weekdays.join(","), updated_at: this.db.ts(s.updatedAt ?? new Date()) };
    await this.db.kysely.insertInto("digest_settings").values({ user_id: s.userId, ...values }).onConflict((oc) => oc.column("user_id").doUpdateSet(values)).execute();
  }

  async listEnabled(): Promise<DigestSettings[]> {
    return (await this.db.kysely.selectFrom("digest_settings").selectAll().where("enabled", "=", 1).execute()).map(toSettings);
  }

  async claim(owner: UserId, localDate: string, at: Date): Promise<boolean> {
    const r = await this.db.kysely
      .insertInto("digest_runs")
      .values({ user_id: owner, local_date: localDate, created_at: this.db.ts(at) })
      .onConflict((oc) => oc.columns(["user_id", "local_date"]).doNothing())
      .executeTakeFirst();
    return Number(r.numInsertedOrUpdatedRows ?? 0) > 0;
  }

  async release(owner: UserId, localDate: string): Promise<void> {
    await this.db.kysely.deleteFrom("digest_runs").where("user_id", "=", owner).where("local_date", "=", localDate).execute();
  }

  async prune(localDate: string): Promise<void> {
    await this.db.kysely.deleteFrom("digest_runs").where("local_date", "<", localDate).execute();
  }
}
