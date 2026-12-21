import { describe, expect, it } from "vitest";
import { AesGcmCrypto, CloudUsageService, UsageProviderRegistry, billingPeriod, type CloudAccount, type CloudAccountId, type CloudAccountRepository, type CloudSnapshot, type NotificationInput, type UsageProvider, type UsageReport, type UserId } from "../src";

const KEY = Buffer.alloc(32, 7).toString("base64");
const owner = "u1" as UserId;
const other = "u2" as UserId;

class MemRepo implements CloudAccountRepository {
  accounts = new Map<string, CloudAccount>();
  snaps = new Map<string, CloudSnapshot>();
  warns = new Map<string, number>();
  async list(o: UserId) { return [...this.accounts.values()].filter((a) => a.ownerId === o); }
  async listEnabled() { return [...this.accounts.values()].filter((a) => a.enabled); }
  async find(o: UserId, id: CloudAccountId) { const a = this.accounts.get(id); return a && a.ownerId === o ? a : null; }
  async insert(a: CloudAccount) { this.accounts.set(a.id, a); }
  async update(a: CloudAccount) { this.accounts.set(a.id, a); }
  async delete(o: UserId, id: CloudAccountId) { if (this.accounts.get(id)?.ownerId === o) this.accounts.delete(id); }
  async snapshots(ids: CloudAccountId[]) { return ids.flatMap((i) => (this.snaps.has(i) ? [this.snaps.get(i)!] : [])); }
  async saveSnapshot(s: CloudSnapshot) { this.snaps.set(s.accountId, s); }
  async warningLevel(a: CloudAccountId, k: string, p: string) { return this.warns.get(`${a}|${k}|${p}`) ?? 0; }
  async setWarning(a: CloudAccountId, k: string, p: string, l: number) { this.warns.set(`${a}|${k}|${p}`, l); }
}

function setup() {
  let now = new Date("2026-12-21T10:00:00Z");
  const repo = new MemRepo();
  const sent: NotificationInput[] = [];
  const calls = { fetch: 0 };
  let value = 50;
  let failWith: string | null = null;
  const provider: UsageProvider = {
    id: "fake",
    displayName: "Fake",
    fields: [
      { key: "token", label: "Token", secret: true, required: true },
      { key: "region", label: "Region", secret: false, required: false },
    ],
    async test(c) { return c.token === "bad-token" ? { ok: false, error: "refused for bad-token" } : { ok: true, accountLabel: "acct", plan: "free" }; },
    async fetchUsage(c): Promise<UsageReport> {
      calls.fetch++;
      if (failWith) throw new Error(`${failWith} with ${c.token}`);
      return { approximate: false, plan: "pro", metrics: [{ key: "bw", label: "Bandwidth", unit: "GB", value, limit: 100 }, { key: "bad", label: "Bad", unit: "", value: Number.NaN }] };
    },
  };
  const service = new CloudUsageService(repo, { findById: async () => ({ id: "a1", ownerId: owner, name: "Work", slug: "work" }) } as never, new UsageProviderRegistry().register(provider), new AesGcmCrypto(KEY), { notify: async (_u, n) => void sent.push(n) }, { now: () => now }, { syncIntervalMinutes: 60, language: "en", webUrl: "https://qd.example" });
  return { service, repo, sent, calls, set: (v: number) => (value = v), fail: (m: string | null) => (failWith = m), advance: (min: number) => (now = new Date(now.getTime() + min * 60_000)), now: () => now };
}

describe("billing period", () => {
  it("counts from the start day in UTC", () => {
    expect(billingPeriod(new Date("2026-12-21T10:00:00Z"), 1)).toEqual({ from: new Date("2026-12-01T00:00:00Z"), to: new Date("2027-01-01T00:00:00Z") });
    expect(billingPeriod(new Date("2026-12-05T10:00:00Z"), 15)).toEqual({ from: new Date("2026-11-15T00:00:00Z"), to: new Date("2026-12-15T00:00:00Z") });
    expect(billingPeriod(new Date("2026-01-10T10:00:00Z"), 28)).toEqual({ from: new Date("2025-12-28T00:00:00Z"), to: new Date("2026-01-28T00:00:00Z") });
  });
});

describe("cloud accounts", () => {
  it("stores credentials encrypted, tests them first, and never returns secrets", async () => {
    const t = setup();
    await expect(t.service.add(owner, { provider: "fake", name: "A", credentials: { token: "bad-token" } })).rejects.toThrow(/refused for \*\*\*/); // the secret is masked in the error
    await expect(t.service.add(owner, { provider: "fake", name: "A", credentials: {} })).rejects.toThrow(/Token is required/);
    await expect(t.service.add(owner, { provider: "fake", name: "A", credentials: { token: "x", nope: "y" } })).rejects.toThrow(/unknown field/);
    await expect(t.service.add(owner, { provider: "nobody", name: "A", credentials: { token: "x" } })).rejects.toThrow(/unknown provider/);
    const v = await t.service.add(owner, { provider: "fake", name: "Work account", credentials: { token: "s3cret-token", region: "eu" }, areaId: "a1" });
    expect(JSON.stringify(v)).not.toContain("s3cret-token");
    expect(v.credentials).toEqual({ token: { secret: true, set: true, value: null }, region: { secret: false, set: true, value: "eu" } });
    expect(v).toMatchObject({ providerName: "Fake", accountLabel: "acct", plan: "pro", areaId: "a1", error: null });
    const stored = [...t.repo.accounts.values()][0]!;
    expect(JSON.stringify(stored)).not.toContain("s3cret-token");
    expect(v.metrics).toHaveLength(1); // the metric with a bad number is dropped
    expect(v.metrics[0]).toMatchObject({ key: "bw", value: 50, effectiveLimit: 100, percent: 50 });
  });

  it("keeps secrets when other fields change, and checks changed credentials again", async () => {
    const t = setup();
    const a = await t.service.add(owner, { provider: "fake", name: "A", credentials: { token: "tok-1" } });
    const renamed = await t.service.update(owner, a.id as CloudAccountId, { name: "B", credentials: { region: "us" } });
    expect(renamed.name).toBe("B");
    expect(renamed.credentials.token.set).toBe(true);
    await expect(t.service.update(owner, a.id as CloudAccountId, { credentials: { token: "bad-token" } })).rejects.toThrow(/refused/);
    await expect(t.service.update(owner, a.id as CloudAccountId, { credentials: { token: null } })).rejects.toThrow(/Token is required/);
    const cleared = await t.service.update(owner, a.id as CloudAccountId, { credentials: { region: null } });
    expect(cleared.credentials.region.set).toBe(false);
  });

  it("is private to its owner", async () => {
    const t = setup();
    const a = await t.service.add(owner, { provider: "fake", name: "A", credentials: { token: "t" } });
    expect(await t.service.list(other)).toEqual([]);
    await expect(t.service.sync(other, a.id as CloudAccountId)).rejects.toThrow(/not found/);
    await expect(t.service.update(other, a.id as CloudAccountId, { name: "x" })).rejects.toThrow(/not found/);
    await expect(t.service.remove(other, a.id as CloudAccountId)).rejects.toThrow(/not found/);
    await expect(t.service.add(other, { provider: "fake", name: "A", credentials: { token: "t" }, areaId: "a1" })).resolves.toBeTruthy(); // area lookup is per owner in the real repository
  });

  it("validates limits, the period day and the name", async () => {
    const t = setup();
    const base = { provider: "fake", credentials: { token: "t" } };
    await expect(t.service.add(owner, { ...base, name: " " })).rejects.toThrow();
    await expect(t.service.add(owner, { ...base, name: "A", periodStartDay: 31 })).rejects.toThrow(/1 to 28/);
    await expect(t.service.add(owner, { ...base, name: "A", limits: { bw: -1 } })).rejects.toThrow(/above 0/);
    const a = await t.service.add(owner, { ...base, name: "A", limits: { bw: 200 } });
    expect(a.metrics[0]).toMatchObject({ effectiveLimit: 200, percent: 25 }); // the person's limit wins over the provider's
    const b = await t.service.update(owner, a.id as CloudAccountId, { limits: { bw: null } });
    expect(b.metrics[0]!.effectiveLimit).toBe(100);
  });
});

describe("fetching and warnings", () => {
  it("warns once per level and period, not on every fetch", async () => {
    const t = setup();
    const a = await t.service.add(owner, { provider: "fake", name: "Work", credentials: { token: "t" } });
    expect(t.sent).toEqual([]);
    t.set(85);
    await t.service.sync(owner, a.id as CloudAccountId);
    await t.service.sync(owner, a.id as CloudAccountId);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({ category: "usage_warning", title: "Work: Bandwidth at 80%", link: "https://qd.example/cloud" });
    t.set(96);
    await t.service.sync(owner, a.id as CloudAccountId);
    expect(t.sent).toHaveLength(2);
    expect(t.sent[1]!.title).toBe("Work: Bandwidth at 95%");
    t.set(97);
    await t.service.sync(owner, a.id as CloudAccountId);
    expect(t.sent).toHaveLength(2);
    t.advance(60 * 24 * 12); // next billing period
    await t.service.sync(owner, a.id as CloudAccountId);
    expect(t.sent).toHaveLength(3);
  });

  it("keeps the last good numbers when a fetch fails and hides secrets in the reason", async () => {
    const t = setup();
    const a = await t.service.add(owner, { provider: "fake", name: "A", credentials: { token: "secret-abc" } });
    t.fail("quota exceeded");
    t.advance(5);
    const v = await t.service.sync(owner, a.id as CloudAccountId);
    expect(v.error).toBe("quota exceeded with ***");
    expect(v.metrics).toHaveLength(1);
    expect(v.fetchedAt).toEqual(new Date("2026-12-21T10:00:00Z"));
    expect(v.attemptedAt).toEqual(new Date("2026-12-21T10:05:00Z"));
    t.fail(null);
    expect((await t.service.sync(owner, a.id as CloudAccountId)).error).toBeNull();
  });

  it("syncs only accounts that are due and counts failures", async () => {
    const t = setup();
    await t.service.add(owner, { provider: "fake", name: "A", credentials: { token: "t" } });
    const b = await t.service.add(owner, { provider: "fake", name: "B", credentials: { token: "t" } });
    expect(t.calls.fetch).toBe(2);
    expect(await t.service.syncDue()).toEqual({ checked: 2, synced: 0, failed: 0 });
    t.advance(61);
    t.fail("down");
    expect(await t.service.syncDue()).toEqual({ checked: 2, synced: 0, failed: 2 });
    await t.service.update(owner, b.id as CloudAccountId, { enabled: false });
    t.fail(null);
    t.advance(61);
    expect(await t.service.syncDue()).toEqual({ checked: 1, synced: 1, failed: 0 });
  });
});
