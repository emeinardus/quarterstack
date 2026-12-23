// SPDX-License-Identifier: AGPL-3.0-only
import type { AreaId, CloudAccount, CloudAccountId, CloudAccountRepository, CloudSnapshot, UsageMetric, UserId } from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { CloudAccountsTable, CloudSnapshotsTable } from "../schema";

const toAccount = (r: Selectable<CloudAccountsTable>): CloudAccount => ({
  id: r.id as CloudAccountId,
  ownerId: r.owner_id as UserId,
  provider: r.provider,
  name: r.name,
  areaId: (r.area_id as AreaId | null) ?? null,
  credentials: { ciphertext: r.credentials_ciphertext, nonce: r.credentials_nonce, keyVersion: Number(r.key_version) },
  accountLabel: r.account_label,
  plan: r.plan,
  limits: JSON.parse(r.limits_json) as Record<string, number>,
  periodStartDay: Number(r.period_start_day),
  enabled: Number(r.enabled) === 1,
  createdAt: toDate(r.created_at),
  updatedAt: toDate(r.updated_at),
});

const toSnapshot = (r: Selectable<CloudSnapshotsTable>): CloudSnapshot => ({
  accountId: r.account_id as CloudAccountId,
  attemptedAt: toDate(r.attempted_at),
  fetchedAt: r.fetched_at ? toDate(r.fetched_at) : null,
  periodFrom: r.period_from ? toDate(r.period_from) : null,
  periodTo: r.period_to ? toDate(r.period_to) : null,
  approximate: Number(r.approximate) === 1,
  metrics: JSON.parse(r.metrics_json) as UsageMetric[],
  error: r.error,
});

export class SqlCloudAccountRepository implements CloudAccountRepository {
  constructor(private readonly db: Db) {}

  async list(owner: UserId): Promise<CloudAccount[]> {
    return (await this.db.kysely.selectFrom("cloud_accounts").selectAll().where("owner_id", "=", owner).orderBy("id").execute()).map(toAccount);
  }

  async listEnabled(): Promise<CloudAccount[]> {
    return (await this.db.kysely.selectFrom("cloud_accounts").selectAll().where("enabled", "=", 1).orderBy("id").execute()).map(toAccount);
  }

  async find(owner: UserId, id: CloudAccountId): Promise<CloudAccount | null> {
    const r = await this.db.kysely.selectFrom("cloud_accounts").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return r ? toAccount(r) : null;
  }

  async insert(a: CloudAccount): Promise<void> {
    await this.db.kysely.insertInto("cloud_accounts").values(this.values(a)).execute();
  }

  async update(a: CloudAccount): Promise<void> {
    const { id: _id, owner_id: _owner, created_at: _created, ...rest } = this.values(a);
    await this.db.kysely.updateTable("cloud_accounts").set(rest).where("owner_id", "=", a.ownerId).where("id", "=", a.id).execute();
  }

  async delete(owner: UserId, id: CloudAccountId): Promise<void> {
    await this.db.kysely.deleteFrom("cloud_accounts").where("owner_id", "=", owner).where("id", "=", id).execute();
  }

  async snapshots(ids: CloudAccountId[]): Promise<CloudSnapshot[]> {
    if (ids.length === 0) return [];
    return (await this.db.kysely.selectFrom("cloud_snapshots").selectAll().where("account_id", "in", ids).execute()).map(toSnapshot);
  }

  async saveSnapshot(s: CloudSnapshot): Promise<void> {
    const values = {
      attempted_at: this.db.ts(s.attemptedAt),
      fetched_at: s.fetchedAt ? this.db.ts(s.fetchedAt) : null,
      period_from: s.periodFrom ? this.db.ts(s.periodFrom) : null,
      period_to: s.periodTo ? this.db.ts(s.periodTo) : null,
      approximate: s.approximate ? 1 : 0,
      metrics_json: JSON.stringify(s.metrics),
      error: s.error,
    };
    await this.db.kysely
      .insertInto("cloud_snapshots")
      .values({ account_id: s.accountId, ...values })
      .onConflict((oc) => oc.column("account_id").doUpdateSet(values))
      .execute();
  }

  async warningLevel(accountId: CloudAccountId, metricKey: string, periodKey: string): Promise<number> {
    const r = await this.db.kysely.selectFrom("cloud_warnings").select("level").where("account_id", "=", accountId).where("metric_key", "=", metricKey).where("period_key", "=", periodKey).executeTakeFirst();
    return r ? Number(r.level) : 0;
  }

  async setWarning(accountId: CloudAccountId, metricKey: string, periodKey: string, level: number, at: Date): Promise<void> {
    await this.db.kysely
      .insertInto("cloud_warnings")
      .values({ account_id: accountId, metric_key: metricKey, period_key: periodKey, level, created_at: this.db.ts(at) })
      .onConflict((oc) => oc.columns(["account_id", "metric_key", "period_key"]).doUpdateSet({ level }))
      .execute();
  }

  private values(a: CloudAccount) {
    return {
      id: a.id,
      owner_id: a.ownerId,
      provider: a.provider,
      name: a.name,
      area_id: a.areaId,
      credentials_ciphertext: a.credentials.ciphertext,
      credentials_nonce: a.credentials.nonce,
      key_version: a.credentials.keyVersion,
      account_label: a.accountLabel,
      plan: a.plan,
      limits_json: JSON.stringify(a.limits),
      period_start_day: a.periodStartDay,
      enabled: a.enabled ? 1 : 0,
      created_at: this.db.ts(a.createdAt),
      updated_at: this.db.ts(a.updatedAt),
    };
  }
}
