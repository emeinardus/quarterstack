import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ulid, type User, type UserId } from "@quarterstack/core";
import { createDb, migrateToLatest, SqlDigestRepository, SqlUserRepository, type Db } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

describe.each(dialects)("digest repository on %s", (_n, url) => {
  let db: Db;
  let repo: SqlDigestRepository;
  let a: UserId;
  let b: UserId;
  const at = new Date(Date.UTC(2026, 11, 21, 7));

  async function user(name: string): Promise<UserId> {
    const u: User = { id: ulid() as UserId, email: `${name}-${ulid()}@example.org`, name, role: "admin", passwordHash: "x", timezone: "UTC", createdAt: new Date(), updatedAt: new Date() };
    await new SqlUserRepository(db).save(u);
    return u.id;
  }

  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
    repo = new SqlDigestRepository(db);
    a = await user("ana");
    b = await user("bo");
  });
  afterAll(async () => db.close());

  it("stores settings per person and updates them in place", async () => {
    expect(await repo.find(a)).toBeNull();
    await repo.save({ userId: a, enabled: true, time: "07:30", timezone: "Europe/Berlin", weekdays: [1, 2, 3], updatedAt: at });
    await repo.save({ userId: b, enabled: false, time: "09:00", timezone: "UTC", weekdays: [7], updatedAt: at });
    expect(await repo.find(a)).toMatchObject({ enabled: true, time: "07:30", timezone: "Europe/Berlin", weekdays: [1, 2, 3] });
    await repo.save({ userId: a, enabled: true, time: "08:15", timezone: "Europe/Berlin", weekdays: [1, 5], updatedAt: at });
    expect(await repo.find(a)).toMatchObject({ time: "08:15", weekdays: [1, 5] });
    // A shared test database may hold settings of earlier runs: look at this test's own people only.
    expect((await repo.listEnabled()).map((s) => s.userId).filter((id) => id === a || id === b)).toEqual([a]);
  });

  it("lets only the first claim of a person and date through, until it is given back", async () => {
    expect(await repo.claim(a, "2026-12-21", at)).toBe(true);
    expect(await repo.claim(a, "2026-12-21", at)).toBe(false);
    expect(await repo.claim(b, "2026-12-21", at)).toBe(true);
    expect(await repo.claim(a, "2026-12-22", at)).toBe(true);
    await repo.release(a, "2026-12-21");
    expect(await repo.claim(a, "2026-12-21", at)).toBe(true);
  });

  it("forgets old claims only", async () => {
    await repo.prune("2026-12-22");
    expect(await repo.claim(a, "2026-12-21", at)).toBe(true); // was pruned
    expect(await repo.claim(a, "2026-12-22", at)).toBe(false); // kept
  });
});
