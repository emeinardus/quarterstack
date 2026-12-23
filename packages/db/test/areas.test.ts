import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AreaService, ProjectService, slugify, ulid, type User, type UserId } from "@quarterstack/core";
import { createDb, migrateToLatest, SqlAreaRepository, SqlProjectRepository, SqlUserRepository, type Db } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

describe("slugify", () => {
  it("handles umlauts and punctuation", () => {
    expect(slugify("Mein Verein e.V.")).toBe("mein-verein-e-v");
    expect(slugify("Straße & Söhne")).toBe("strasse-sohne");
  });
});

describe.each(dialects)("areas on %s", (_name, url) => {
  let db: Db;
  let owner: UserId;
  const clock = { now: () => new Date() };

  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
    const u: User = { id: ulid() as UserId, email: `area-${ulid()}@example.org`, name: "x", role: "admin", passwordHash: "x", timezone: "UTC", createdAt: new Date(), updatedAt: new Date() };
    await new SqlUserRepository(db).save(u);
    owner = u.id;
  });
  afterAll(async () => db.close());

  it("starts empty: no area is predefined", async () => {
    expect(await new AreaService(new SqlAreaRepository(db), clock).list(owner)).toEqual([]);
  });

  it("creates user-defined areas and assigns projects", async () => {
    const areas = new AreaService(new SqlAreaRepository(db), clock);
    const a = await areas.create(owner, { name: "Side Project" });
    expect(a.slug).toBe("side-project");
    await expect(areas.create(owner, { name: "side project" })).rejects.toThrow("already exists");
    expect((await areas.rename(owner, a.id, "Kunde A")).name).toBe("Kunde A");

    const projects = new ProjectService(new SqlProjectRepository(db), clock, new SqlAreaRepository(db));
    const p = await projects.create(owner, { name: "Website", areaId: a.id });
    await projects.create(owner, { name: "No area" });
    expect((await projects.list(owner, { areaId: a.id })).items.map((x) => x.id)).toEqual([p.id]);
  });
});
