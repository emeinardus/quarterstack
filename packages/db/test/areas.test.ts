import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AreaService, ProjectService, contrastRatio, monogramFor, onAccentColor, slugify, ulid, type User, type UserId } from "@quarterdeck/core";
import { createDb, migrateToLatest, SqlAreaRepository, SqlProjectRepository, SqlUserRepository, type Db } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

describe("branding helpers", () => {
  it("derives slug and monogram from any user-chosen name", () => {
    expect(slugify("Mein Verein e.V.")).toBe("mein-verein-e-v");
    expect(slugify("Straße & Söhne")).toBe("strasse-sohne");
    expect(monogramFor("Mein Verein")).toBe("MV");
    expect(monogramFor("ACME")).toBe("ACME");
  });

  it("picks readable text on the accent colour", () => {
    expect(onAccentColor("#9fc7b8")).toBe("#10201a");
    expect(onAccentColor("#7a1fa2")).toBe("#ffffff");
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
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

  it("creates areas with their own branding and assigns projects", async () => {
    const areas = new AreaService(new SqlAreaRepository(db), clock);
    const club = await areas.create(owner, { name: "Sportverein", branding: { accentColor: "#F2C14E" } });
    expect(club.slug).toBe("sportverein");
    expect(club.branding).toMatchObject({ displayName: "Sportverein", accentColor: "#f2c14e", monogram: "S", logoKey: null });

    await expect(areas.create(owner, { name: "sportverein" })).rejects.toThrow("already exists");
    await expect(areas.create(owner, { name: "Dunkel", branding: { accentColor: "#202020" } })).rejects.toThrow("too dark");

    const renamed = await areas.update(owner, club.id, { branding: { displayName: "Mein Club", monogram: "mc" } });
    expect(renamed.branding.monogram).toBe("MC");

    const projects = new ProjectService(new SqlProjectRepository(db), clock);
    const p = await projects.create(owner, { name: "Website", areaId: club.id });
    await projects.create(owner, { name: "Ohne Bereich" });
    const inArea = await projects.list(owner, { areaId: club.id });
    expect(inArea.items.map((x) => x.id)).toEqual([p.id]);
    expect((await projects.get(owner, p.id)).areaId).toBe(club.id);
  });
});
