import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AesGcmCrypto, AreaService, CloudUsageService, UsageProviderRegistry, ulid, type NotificationInput, type User, type UserId, type UsageProvider } from "@quarterstack/core";
import { createDb, migrateToLatest, SqlAreaRepository, SqlCloudAccountRepository, SqlUserRepository, type Db } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

describe.each(dialects)("cloud accounts on %s", (_n, url) => {
  let db: Db;
  let a: UserId;
  let b: UserId;
  let svc: CloudUsageService;
  let areas: AreaService;
  const sent: NotificationInput[] = [];
  let value = 10;
  let t = Date.now();
  const clock = { now: () => new Date((t += 2)) };

  const provider: UsageProvider = {
    id: "fake",
    displayName: "Fake",
    fields: [{ key: "token", label: "Token", secret: true, required: true }],
    test: async () => ({ ok: true, accountLabel: "acct" }),
    fetchUsage: async () => ({ approximate: false, metrics: [{ key: "bw", label: "Bandwidth", unit: "GB", value, limit: 100, breakdown: [{ name: "site", value: 3 }] }] }),
  };

  async function user(label: string): Promise<UserId> {
    const u: User = { id: ulid() as UserId, email: `${label}-${ulid()}@example.org`, name: label, role: "admin", passwordHash: "x", timezone: "UTC", createdAt: new Date(), updatedAt: new Date() };
    await new SqlUserRepository(db).save(u);
    return u.id;
  }

  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
    a = await user("ana");
    b = await user("bo");
    const areaRepo = new SqlAreaRepository(db);
    areas = new AreaService(areaRepo, clock);
    svc = new CloudUsageService(new SqlCloudAccountRepository(db), areaRepo, new UsageProviderRegistry().register(provider), new AesGcmCrypto(Buffer.alloc(32, 9).toString("base64")), { notify: async (_u, n) => void sent.push(n) }, clock, { syncIntervalMinutes: 60, language: "de", webUrl: null });
  });
  afterAll(async () => db.close());

  it("round-trips an account with its snapshot, and keeps the token encrypted at rest", async () => {
    const area = await areas.create(a, { name: "Kunde" });
    const v = await svc.add(a, { provider: "fake", name: "Mein Konto", credentials: { token: "plain-secret-xyz" }, areaId: area.id, limits: { bw: 50 }, periodStartDay: 5 });
    expect(v).toMatchObject({ areaId: area.id, periodStartDay: 5, error: null });
    expect(v.metrics[0]).toMatchObject({ value: 10, effectiveLimit: 50, percent: 20, breakdown: [{ name: "site", value: 3 }] });
    const raw = await db.kysely.selectFrom("cloud_accounts").selectAll().where("id", "=", v.id).executeTakeFirstOrThrow();
    expect(JSON.stringify(raw)).not.toContain("plain-secret-xyz");
    expect((await svc.list(a)).map((x) => x.id)).toEqual([v.id]);
    expect(await svc.list(b)).toEqual([]);
  });

  it("replaces the snapshot on every fetch and warns once per level", async () => {
    sent.length = 0;
    const v = await svc.add(a, { provider: "fake", name: "Zweites", credentials: { token: "t" } });
    value = 85;
    await svc.sync(a, v.id as never);
    await svc.sync(a, v.id as never);
    expect(sent.map((s) => s.title)).toEqual(["Zweites: Bandwidth bei 80 %"]);
    expect((await db.kysely.selectFrom("cloud_snapshots").select("account_id").where("account_id", "=", v.id).execute()).length).toBe(1);
    expect((await db.kysely.selectFrom("cloud_warnings").selectAll().where("account_id", "=", v.id).execute()).length).toBe(1);
    value = 96;
    await svc.sync(a, v.id as never);
    expect(sent.at(-1)!.title).toBe("Zweites: Bandwidth bei 95 %");
  });

  it("removing an account removes its snapshot and warnings; removing an area only detaches it", async () => {
    const area = await areas.create(a, { name: "Weg" });
    const v = await svc.add(a, { provider: "fake", name: "Drittes", credentials: { token: "t" }, areaId: area.id });
    await db.kysely.deleteFrom("areas").where("id", "=", area.id).execute();
    expect((await svc.list(a)).find((x) => x.id === v.id)!.areaId).toBeNull();
    await svc.remove(a, v.id as never);
    expect(await db.kysely.selectFrom("cloud_snapshots").selectAll().where("account_id", "=", v.id).execute()).toEqual([]);
  });
});
