// SPDX-License-Identifier: AGPL-3.0-only
import { languageOf, type LanguageSettings } from "./language-of";
import type { Area } from "../domain/area";
import type { CloudAccount, CloudSnapshot } from "../domain/cloud";
import { ulid, type CloudAccountId, type UserId } from "../domain/ids";
import type { Notifier } from "../domain/notification";
import { DomainError, invalid } from "../errors";
import type { Clock, Crypto, Logger } from "../ports/infrastructure";
import type { AreaRepository, CloudAccountRepository } from "../ports/repositories";
import { crossedThresholds, usagePercent, type UsageMetric, type UsageProvider, type UsageProviderRegistry } from "../ports/usage";
import { text } from "./validation";

export const MAX_CLOUD_ACCOUNTS = 50;
const MAX_FIELD = 4000;
const PROVIDER_TIMEOUT_MS = 20_000;
const UNREADABLE = "the stored credentials cannot be read (was ENCRYPTION_KEY changed?); enter them again";

export interface CloudAccountInput {
  provider: string;
  name: string;
  areaId?: string | null;
  credentials: Record<string, string>;
  limits?: Record<string, number>;
  periodStartDay?: number;
}

export interface CloudAccountPatch {
  name?: string;
  areaId?: string | null;
  /** Only the fields given are changed; `null` removes an optional field. Secrets that are not given stay as they are. */
  credentials?: Record<string, string | null>;
  limits?: Record<string, number | null>;
  periodStartDay?: number;
  enabled?: boolean;
}

export interface MetricView extends UsageMetric {
  /** The person's limit if set, else the provider's. */
  effectiveLimit: number | null;
  percent: number | null;
}

/** What the screen gets. Secret values are never part of it, only whether they are set. */
export interface CloudAccountView {
  id: string;
  provider: string;
  providerName: string;
  name: string;
  areaId: string | null;
  accountLabel: string | null;
  plan: string | null;
  enabled: boolean;
  periodStartDay: number;
  limits: Record<string, number>;
  credentials: Record<string, { secret: boolean; set: boolean; value: string | null }>;
  attemptedAt: Date | null;
  fetchedAt: Date | null;
  periodFrom: Date | null;
  periodTo: Date | null;
  approximate: boolean;
  error: string | null;
  metrics: MetricView[];
}

export interface CloudSyncResult {
  checked: number;
  synced: number;
  failed: number;
}

/** Start and end (exclusive) of the billing period that contains `now`, counted in UTC. */
export function billingPeriod(now: Date, startDay: number): { from: Date; to: Date } {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const startsThisMonth = now.getUTCDate() >= startDay;
  const from = new Date(Date.UTC(y, startsThisMonth ? m : m - 1, startDay));
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, startDay));
  return { from, to };
}

const withTimeout = <T>(work: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("the provider did not answer in time")), ms);
    work.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e)),
    );
  });

/** Cloud accounts, their stored credentials, usage fetches through provider plugins, and warnings at 80 and 95 percent. */
export class CloudUsageService {
  constructor(
    private readonly accounts: CloudAccountRepository,
    private readonly areas: AreaRepository,
    private readonly registry: UsageProviderRegistry,
    private readonly crypto: Crypto,
    private readonly notifier: Notifier,
    private readonly clock: Clock,
    private readonly settings: { syncIntervalMinutes: number; language: "de" | "en"; languageFor?: LanguageSettings["languageFor"]; webUrl: string | null },
    private readonly log?: Logger,
  ) {}

  providers() {
    return this.registry.list().map((p) => ({ id: p.id, displayName: p.displayName, fields: p.fields }));
  }

  async list(owner: UserId): Promise<CloudAccountView[]> {
    const accounts = await this.accounts.list(owner);
    const snaps = new Map((await this.accounts.snapshots(accounts.map((a) => a.id))).map((s) => [s.accountId, s]));
    return accounts.map((a) => this.view(a, snaps.get(a.id) ?? null));
  }

  async add(owner: UserId, input: CloudAccountInput): Promise<CloudAccountView> {
    const provider = this.provider(input.provider);
    const name = (input.name ?? "").trim();
    text("name", name, 80, true);
    if ((await this.accounts.list(owner)).length >= MAX_CLOUD_ACCOUNTS) throw new DomainError("conflict", `at most ${MAX_CLOUD_ACCOUNTS} accounts`);
    const credentials = this.checkCredentials(provider, input.credentials, true);
    const probe = await this.test(provider, credentials);
    const now = this.clock.now();
    const account: CloudAccount = {
      id: ulid(now.getTime()) as CloudAccountId,
      ownerId: owner,
      provider: provider.id,
      name,
      areaId: await this.area(owner, input.areaId),
      credentials: this.crypto.encrypt(JSON.stringify(credentials)),
      accountLabel: probe.accountLabel ?? null,
      plan: probe.plan ?? null,
      limits: this.checkLimits(input.limits),
      periodStartDay: this.checkDay(input.periodStartDay),
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    await this.accounts.insert(account);
    return this.refresh(account);
  }

  async update(owner: UserId, id: CloudAccountId, patch: CloudAccountPatch): Promise<CloudAccountView> {
    const account = await this.require(owner, id);
    const provider = this.provider(account.provider);
    const next: CloudAccount = { ...account, updatedAt: this.clock.now() };
    if (patch.name !== undefined) {
      next.name = patch.name.trim();
      text("name", next.name, 80, true);
    }
    if (patch.areaId !== undefined) next.areaId = await this.area(owner, patch.areaId);
    if (patch.periodStartDay !== undefined) next.periodStartDay = this.checkDay(patch.periodStartDay);
    if (patch.enabled !== undefined) next.enabled = !!patch.enabled;
    if (patch.limits) {
      const merged: Record<string, number | null> = { ...account.limits, ...patch.limits };
      next.limits = this.checkLimits(Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== null)) as Record<string, number>);
    }
    if (patch.credentials && Object.keys(patch.credentials).length > 0) {
      const stored = this.credentialsOf(account) ?? {}; // unreadable: everything has to be entered again
      assertSameDestination(provider, stored, patch.credentials);
      const merged: Record<string, string> = { ...stored };
      for (const [k, v] of Object.entries(patch.credentials)) {
        if (v === null) delete merged[k];
        else merged[k] = v;
      }
      const credentials = this.checkCredentials(provider, merged, true);
      const probe = await this.test(provider, credentials);
      next.credentials = this.crypto.encrypt(JSON.stringify(credentials));
      next.accountLabel = probe.accountLabel ?? null;
      next.plan = probe.plan ?? null;
    }
    await this.accounts.update(next);
    return this.refresh(next);
  }

  async remove(owner: UserId, id: CloudAccountId): Promise<void> {
    await this.require(owner, id);
    await this.accounts.delete(owner, id);
  }

  /** Fetches now, whatever the interval. A failure is saved on the account and shown, not thrown. */
  async sync(owner: UserId, id: CloudAccountId): Promise<CloudAccountView> {
    return this.refresh(await this.require(owner, id));
  }

  /** For the scheduler: fetches the accounts that have not been fetched within the interval. */
  async syncDue(): Promise<CloudSyncResult> {
    const accounts = await this.accounts.listEnabled();
    const snaps = new Map((await this.accounts.snapshots(accounts.map((a) => a.id))).map((s) => [s.accountId, s]));
    const now = this.clock.now().getTime();
    const interval = this.settings.syncIntervalMinutes * 60_000;
    const result: CloudSyncResult = { checked: accounts.length, synced: 0, failed: 0 };
    for (const a of accounts) {
      const last = snaps.get(a.id)?.attemptedAt.getTime();
      if (last !== undefined && now - last < interval) continue;
      try {
        const v = await this.refresh(a);
        if (v.error) result.failed++;
        else result.synced++;
      } catch (err) {
        result.failed++;
        this.log?.warn({ reason: err instanceof Error ? err.name : "error" }, "usage sync failed");
      }
    }
    return result;
  }

  // ---------------------------------------------------------------------------------------------

  private async refresh(account: CloudAccount): Promise<CloudAccountView> {
    const provider = this.registry.get(account.provider);
    const now = this.clock.now();
    const credentials = this.credentialsOf(account) ?? {};
    const previous = (await this.accounts.snapshots([account.id]))[0] ?? null;
    let snap: CloudSnapshot;
    try {
      if (!this.credentialsOf(account)) throw new Error(UNREADABLE);
      const period = billingPeriod(now, account.periodStartDay);
      const report = await withTimeout(provider.fetchUsage(credentials, period), PROVIDER_TIMEOUT_MS);
      snap = { accountId: account.id, attemptedAt: now, fetchedAt: now, periodFrom: period.from, periodTo: period.to, approximate: report.approximate, metrics: cleanMetrics(report.metrics), error: null };
      if (report.plan && report.plan !== account.plan) {
        account = { ...account, plan: report.plan, updatedAt: now };
        await this.accounts.update(account);
      }
    } catch (err) {
      snap = { accountId: account.id, attemptedAt: now, fetchedAt: previous?.fetchedAt ?? null, periodFrom: previous?.periodFrom ?? null, periodTo: previous?.periodTo ?? null, approximate: previous?.approximate ?? false, metrics: previous?.metrics ?? [], error: this.safeError(err, credentials) };
    }
    await this.accounts.saveSnapshot(snap);
    if (!snap.error) await this.warn(account, snap);
    return this.view(account, snap);
  }

  private async warn(account: CloudAccount, snap: CloudSnapshot): Promise<void> {
    if (!snap.periodFrom) return;
    const periodKey = snap.periodFrom.toISOString().slice(0, 10);
    for (const m of snap.metrics) {
      const limit = account.limits[m.key] ?? m.limit;
      const level = crossedThresholds({ value: m.value, limit }, [95, 80])[0];
      if (!level) continue;
      if (level <= (await this.accounts.warningLevel(account.id, m.key, periodKey))) continue;
      const percent = usagePercent({ value: m.value, limit })!;
      const de = (await languageOf(this.settings, account.ownerId)) === "de";
      const title = de ? `${account.name}: ${m.label} bei ${level} %` : `${account.name}: ${m.label} at ${level}%`;
      const body = de ? `${m.label} liegt bei ${percent} % des Limits (${m.value} von ${limit} ${m.unit}).` : `${m.label} is at ${percent}% of its limit (${m.value} of ${limit} ${m.unit}).`;
      await this.notifier.notify(account.ownerId, { category: "usage_warning", dedupKey: `usage:${account.id}:${m.key}:${periodKey}:${level}`, title, body, link: this.settings.webUrl ? `${this.settings.webUrl.replace(/\/+$/, "")}/cloud` : null });
      await this.accounts.setWarning(account.id, m.key, periodKey, level, this.clock.now());
    }
  }

  private view(a: CloudAccount, s: CloudSnapshot | null): CloudAccountView {
    const provider = this.registry.list().find((p) => p.id === a.provider);
    const readable = this.credentialsOf(a);
    const stored = readable ?? {};
    const credentials: CloudAccountView["credentials"] = {};
    for (const f of provider?.fields ?? []) credentials[f.key] = { secret: f.secret, set: stored[f.key] !== undefined && stored[f.key] !== "", value: f.secret ? null : (stored[f.key] ?? null) };
    return {
      id: a.id,
      provider: a.provider,
      providerName: provider?.displayName ?? a.provider,
      name: a.name,
      areaId: a.areaId,
      accountLabel: a.accountLabel,
      plan: a.plan,
      enabled: a.enabled,
      periodStartDay: a.periodStartDay,
      limits: a.limits,
      credentials,
      attemptedAt: s?.attemptedAt ?? null,
      fetchedAt: s?.fetchedAt ?? null,
      periodFrom: s?.periodFrom ?? null,
      periodTo: s?.periodTo ?? null,
      approximate: s?.approximate ?? false,
      error: readable ? (s?.error ?? null) : UNREADABLE,
      metrics: (s?.metrics ?? []).map((m) => {
        const effectiveLimit = a.limits[m.key] ?? m.limit ?? null;
        return { ...m, effectiveLimit, percent: usagePercent({ value: m.value, limit: effectiveLimit ?? undefined }) };
      }),
    };
  }

  /** Null when they cannot be decrypted, for example after a move to an instance with another ENCRYPTION_KEY. */
  private credentialsOf(a: CloudAccount): Record<string, string> | null {
    try {
      return JSON.parse(this.crypto.decrypt(a.credentials)) as Record<string, string>;
    } catch {
      return null;
    }
  }

  private provider(id: string): UsageProvider {
    try {
      return this.registry.get(id);
    } catch {
      throw invalid("provider", `unknown provider "${String(id).slice(0, 60)}"`);
    }
  }

  private checkCredentials(provider: UsageProvider, given: Record<string, string>, requireAll: boolean): Record<string, string> {
    const out: Record<string, string> = {};
    const known = new Set(provider.fields.map((f) => f.key));
    for (const [k, v] of Object.entries(given ?? {})) {
      if (!known.has(k)) throw invalid("credentials", `unknown field "${k.slice(0, 60)}"`);
      if (typeof v !== "string") throw invalid("credentials", `${k} must be text`);
      if (v.length > MAX_FIELD) throw invalid("credentials", `${k} is too long`);
      if (v.trim() !== "") out[k] = v;
    }
    if (requireAll) for (const f of provider.fields) if (f.required && !out[f.key]) throw invalid("credentials", `${f.label} is required`);
    return out;
  }

  private async test(provider: UsageProvider, credentials: Record<string, string>) {
    let result;
    try {
      result = await withTimeout(provider.test(credentials), PROVIDER_TIMEOUT_MS);
    } catch (err) {
      throw invalid("credentials", this.safeError(err, credentials));
    }
    if (!result.ok) throw invalid("credentials", this.safeError(new Error(result.error), credentials));
    return result;
  }

  private checkLimits(limits: Record<string, number> | undefined): Record<string, number> {
    const out: Record<string, number> = {};
    const entries = Object.entries(limits ?? {});
    if (entries.length > 100) throw invalid("limits", "at most 100 limits");
    for (const [k, v] of entries) {
      if (k.length === 0 || k.length > 80) throw invalid("limits", "a metric key must be 1 to 80 characters");
      if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) throw invalid("limits", `the limit of ${k.slice(0, 40)} must be a number above 0`);
      out[k] = v;
    }
    return out;
  }

  private checkDay(day: number | undefined): number {
    if (day === undefined) return 1;
    if (!Number.isInteger(day) || day < 1 || day > 28) throw invalid("periodStartDay", "must be a whole number from 1 to 28");
    return day;
  }

  private async area(owner: UserId, id: string | null | undefined): Promise<CloudAccount["areaId"]> {
    if (!id) return null;
    const area: Area | null = await this.areas.findById(owner, id as Area["id"]);
    if (!area) throw invalid("areaId", "that area does not exist");
    return area.id;
  }

  private async require(owner: UserId, id: CloudAccountId): Promise<CloudAccount> {
    const a = await this.accounts.find(owner, id);
    if (!a) throw new DomainError("not_found", "account not found");
    return a;
  }

  /** Words for the screen: no credential value, no long provider output. */
  private safeError(err: unknown, credentials: Record<string, string>): string {
    let msg = err instanceof Error ? err.message : "the provider failed";
    for (const v of Object.values(credentials)) if (v.length >= 4) msg = msg.split(v).join("***");
    return msg.replace(/\s+/g, " ").trim().slice(0, 200) || "the provider failed";
  }
}

const originOf = (v: string): string | null => {
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
};

/** A stored secret is only ever sent where it was meant to go: with a new destination it has to be entered again. */
function assertSameDestination(provider: UsageProvider, stored: Record<string, string>, change: Record<string, string | null>) {
  const moved = provider.fields.some((f) => {
    if (f.secret || !(f.key in change)) return false;
    const before = stored[f.key] ?? "";
    const after = change[f.key] ?? "";
    if (before === after) return false;
    const [a, b] = [originOf(before), originOf(after)];
    return a !== null || b !== null ? a !== b : f.destination === true;
  });
  const kept = moved ? provider.fields.filter((f) => f.secret && stored[f.key] && !(f.key in change)) : [];
  if (kept.length > 0) throw invalid("credentials", `the address changed: enter ${kept.map((f) => f.label).join(", ")} again`);
}

/** Provider output is data from outside: keep only sane numbers and short strings. */
function cleanMetrics(metrics: UsageMetric[]): UsageMetric[] {
  const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : null);
  return (Array.isArray(metrics) ? metrics : []).slice(0, 100).flatMap((m) => {
    const value = num(m?.value);
    if (value === null || typeof m.key !== "string" || m.key === "") return [];
    const limit = num(m.limit);
    return [
      {
        key: m.key.slice(0, 80),
        label: String(m.label ?? m.key).slice(0, 120),
        unit: String(m.unit ?? "").slice(0, 20),
        value,
        ...(limit !== null && limit > 0 ? { limit } : {}),
        ...(Array.isArray(m.breakdown) ? { breakdown: m.breakdown.slice(0, 50).flatMap((b) => (num(b?.value) !== null ? [{ name: String(b.name).slice(0, 80), value: b.value }] : [])) } : {}),
      },
    ];
  });
}
