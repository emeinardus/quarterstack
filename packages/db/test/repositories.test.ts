import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "kysely";
import { ProjectService, ulid, type User, type UserId } from "@quarterdeck/core";
import { createDb, migrateToLatest, migrationStatus, sqlitePath, SqlProjectRepository, SqlUserRepository, type Db, SqlAreaRepository } from "../src";

// Every dialect runs the same suite. PostgreSQL runs when TEST_POSTGRES_URL is set (CI service container).
const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

describe("sqlitePath", () => {
  it("maps URLs to file paths", () => {
    expect(sqlitePath("sqlite:///data/q.db")).toBe("/data/q.db");
    expect(sqlitePath("sqlite://./q.db")).toBe("./q.db");
    expect(sqlitePath("sqlite::memory:")).toBe(":memory:");
  });
});

describe.each(dialects)("repositories on %s", (_name, url) => {
  let db: Db;
  let owner: UserId;
  let other: UserId;

  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
    const users = new SqlUserRepository(db);
    const mk = (email: string): User => ({ id: ulid() as UserId, email, name: email, role: "admin", passwordHash: "x", timezone: "Europe/Berlin", createdAt: new Date(), updatedAt: new Date() });
    const a = mk(`a-${ulid()}@example.org`);
    const b = mk(`b-${ulid()}@example.org`);
    await users.save(a);
    await users.save(b);
    owner = a.id;
    other = b.id;
  });

  afterAll(async () => db.close());

  it("creates the first account once, also with several connections at the same time", async () => {
    // A database of its own: the shared one has accounts already.
    const name = `qdfirst_${ulid().toLowerCase()}`;
    let fresh = url;
    if (db.dialect === "postgres") {
      await sql`create database ${sql.id(name)}`.execute(db.kysely);
      const u = new URL(url);
      u.pathname = `/${name}`;
      fresh = u.toString();
    }
    const own = createDb(fresh);
    try {
      await migrateToLatest(own);
      const users = new SqlUserRepository(own);
      const now = new Date();
      const mk = (n: number): User => ({ id: ulid() as UserId, email: `first-${n}@example.org`, name: "F", role: "admin", passwordHash: "x", timezone: "UTC", emailVerifiedAt: now, createdAt: now, updatedAt: now });
      expect((await Promise.all([1, 2, 3, 4, 5].map((n) => users.saveFirst(mk(n))))).filter(Boolean)).toHaveLength(1);
      expect(await users.count()).toBe(1);
    } finally {
      await own.close();
      if (db.dialect === "postgres") await sql`drop database ${sql.id(name)}`.execute(db.kysely);
    }
  });

  it("records the applied migration", async () => {
    const status = await migrationStatus(db);
    expect(status[0]?.executedAt).toBeInstanceOf(Date);
  });

  it("creates, updates and pages projects per owner", async () => {
    const service = new ProjectService(new SqlProjectRepository(db), { now: () => new Date() }, new SqlAreaRepository(db));
    const created = [];
    for (let i = 0; i < 3; i++) created.push(await service.create(owner, { name: `Project ${i}`, startDate: "2026-12-01" }));
    await service.create(other, { name: "Not mine" });

    const updated = await service.update(owner, created[0]!.id, { status: "paused", description: "later" });
    expect(updated.status).toBe("paused");
    expect((await service.get(owner, created[0]!.id)).description).toBe("later");

    const page1 = await service.list(owner, {}, 2);
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = await service.list(owner, {}, 2, page1.nextCursor);
    expect(page2.items.map((p) => p.ownerId)).toEqual([owner]);
    expect(page2.nextCursor).toBeNull();

    const paused = await service.list(owner, { status: ["paused"] });
    expect(paused.items.map((p) => p.id)).toEqual([created[0]!.id]);
    await expect(service.get(other, created[0]!.id)).rejects.toThrow("project not found");
  });

  it("rejects invalid input", async () => {
    const service = new ProjectService(new SqlProjectRepository(db), { now: () => new Date() }, new SqlAreaRepository(db));
    await expect(service.create(owner, { name: " " })).rejects.toThrow("name is required");
    await expect(service.create(owner, { name: "x", startDate: "2026-12-10", targetDate: "2026-12-01" })).rejects.toThrow("target date");
  });
});
