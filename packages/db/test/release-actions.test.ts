import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ulid, type User, type UserId } from "@quarterstack/core";
import { createDb, migrateToLatest, SqlReleaseActionRepository, SqlUserRepository, type Db } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

describe.each(dialects)("release actions on %s", (_n, url) => {
  let db: Db;
  let a: UserId;
  let b: UserId;
  let repo: SqlReleaseActionRepository;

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
    repo = new SqlReleaseActionRepository(db);
  });
  afterAll(async () => db.close());

  it("lets exactly one request take a key", async () => {
    const now = new Date();
    const results = await Promise.all([repo.claim(a, "key-0001", "create:r:v1", now), repo.claim(a, "key-0001", "create:r:v1", now), repo.claim(a, "key-0001", "create:r:v1", now)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await repo.find(a, "key-0001")).toMatchObject({ scope: "create:r:v1", status: "pending", response: null });
  });

  it("keeps the answer, frees keys and keeps people apart", async () => {
    await repo.claim(a, "key-0002", "s", new Date());
    await repo.complete(a, "key-0002", '{"ok":true}');
    expect(await repo.find(a, "key-0002")).toMatchObject({ status: "done", response: '{"ok":true}' });
    expect(await repo.find(b, "key-0002")).toBeNull();
    expect(await repo.claim(b, "key-0002", "s", new Date())).toBe(true);
    await repo.release(a, "key-0002");
    expect(await repo.find(a, "key-0002")).toBeNull();
    expect(await repo.claim(a, "key-0002", "s", new Date())).toBe(true);
  });

  it("forgets old keys", async () => {
    const old = new Date(Date.now() - 10 * 24 * 3600_000);
    await repo.claim(a, "key-old-1", "s", old);
    await repo.claim(a, "key-new-1", "s", new Date());
    await repo.purge(new Date(Date.now() - 24 * 3600_000));
    expect(await repo.find(a, "key-old-1")).toBeNull();
    expect(await repo.find(a, "key-new-1")).not.toBeNull();
  });
});
