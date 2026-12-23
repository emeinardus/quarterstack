// SPDX-License-Identifier: AGPL-3.0-only
import type { StandupDay, StandupRepository, UserId } from "@quarterstack/core";
import { toDate, type Db } from "../connection";

export class SqlStandupRepository implements StandupRepository {
  constructor(private readonly db: Db) {}

  async list(owner: UserId, dates: string[]): Promise<StandupDay[]> {
    if (dates.length === 0) return [];
    const rows = await this.db.kysely.selectFrom("standup_days").selectAll().where("owner_id", "=", owner).where("local_date", "in", dates).execute();
    return rows.map((r) => ({ date: r.local_date, entries: JSON.parse(r.entries_json) as StandupDay["entries"], complete: r.complete === 1, savedAt: toDate(r.saved_at) }));
  }

  async save(owner: UserId, day: StandupDay): Promise<void> {
    const values = { entries_json: JSON.stringify(day.entries), complete: day.complete ? 1 : 0, saved_at: this.db.ts(day.savedAt) };
    await this.db.kysely.insertInto("standup_days").values({ owner_id: owner, local_date: day.date, ...values }).onConflict((oc) => oc.columns(["owner_id", "local_date"]).doUpdateSet(values)).execute();
  }

  async savedAt(dates: string[]): Promise<{ owner: UserId; date: string; savedAt: Date }[]> {
    if (dates.length === 0) return [];
    const rows = await this.db.kysely.selectFrom("standup_days").select(["owner_id", "local_date", "saved_at"]).where("local_date", "in", dates).execute();
    return rows.map((r) => ({ owner: r.owner_id as UserId, date: r.local_date, savedAt: toDate(r.saved_at) }));
  }

  async people(): Promise<{ id: UserId; timezone: string }[]> {
    return (await this.db.kysely.selectFrom("users").select(["id", "timezone"]).execute()).map((r) => ({ id: r.id as UserId, timezone: r.timezone }));
  }
}
