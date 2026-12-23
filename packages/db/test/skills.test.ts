
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ProjectService, SkillService, ulid, type GitHubConnectionId, type SkillFile, type SkillStorage, type User, type UserId } from "@quarterstack/core";
import { createDb, migrateToLatest, SqlProjectRepository, SqlSearchIndex, SqlGitHubConnectionRepository, SqlSkillRepository, SqlSkillStorageRepository, SqlUserRepository, type Db, SqlAreaRepository } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

const file = (path: string, text: string): SkillFile => ({ path, data: new TextEncoder().encode(text) });
const skillMd = (name: string, body = "Body", description = "Does a thing") => file("SKILL.md", `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`);

describe.each(dialects)("skills on %s", (_n, url) => {
  let db: Db;
  let a: UserId;
  let b: UserId;
  let svc: SkillService;
  let projects: ProjectService;
  let t = Date.now();
  const clock = { now: () => new Date((t += 2)) };
  const name = (base: string) => `${base}-${ulid().slice(-6).toLowerCase()}`;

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
    const projectRepo = new SqlProjectRepository(db);
    projects = new ProjectService(projectRepo, clock, new SqlAreaRepository(db));
    svc = new SkillService(new SqlSkillRepository(db), projectRepo, clock, new SqlSearchIndex(db));
  });
  afterAll(async () => db.close());

  it("creates a skill from SKILL.md and reads name and description from it", async () => {
    const n = name("alpha");
    const r = await svc.push(a, [skillMd(n, "Body", "Alpha does things"), file("scripts/run.py", "print(1)"), { path: "img/x.bin", data: new Uint8Array([0, 1, 2, 255]) }], { replace: false });
    expect(r).toMatchObject({ created: true, changed: true, skill: { name: n, description: "Alpha does things", version: 1, fileCount: 3 } });
    const d = await svc.get(a, r.skill.id);
    expect(d.files).toEqual([{ path: "SKILL.md", size: expect.any(Number), text: true }, { path: "img/x.bin", size: 4, text: false }, { path: "scripts/run.py", size: 8, text: true }]);
    const bin = await svc.readFile(a, r.skill.id, "img/x.bin");
    expect(bin).toMatchObject({ text: null, base64: Buffer.from([0, 1, 2, 255]).toString("base64") });
    expect((await svc.readFile(a, r.skill.id, "scripts/run.py")).text).toBe("print(1)");
    await expect(svc.readFile(a, r.skill.id, "nope.txt")).rejects.toThrow("not found");
  });

  it("keeps skills private and names unique per person", async () => {
    const n = name("private");
    const r = await svc.push(a, [skillMd(n)], { replace: false });
    await expect(svc.push(a, [skillMd(n)], { replace: false })).rejects.toThrow("already have a skill");
    await expect(svc.get(b, r.skill.id)).rejects.toThrow("not found");
    expect((await svc.list(b)).map((s) => s.id)).not.toContain(r.skill.id);
    await expect(svc.save(b, r.skill.id, { remove: ["SKILL.md"] })).rejects.toThrow("not found");
    await expect(svc.delete(b, r.skill.id)).rejects.toThrow("not found");
    expect((await svc.push(b, [skillMd(n)], { replace: false })).created).toBe(true);
  });

  it("adds a version per change, none when nothing changed, and keeps shared content once", async () => {
    const n = name("versions");
    const r = await svc.push(a, [skillMd(n, "one"), file("notes.md", "stay")], { replace: false });
    const id = r.skill.id;
    const same = await svc.save(a, id, { put: [file("notes.md", "stay")] });
    expect(same).toMatchObject({ changed: false, skill: { version: 1 } });
    const s2 = await svc.save(a, id, { put: [skillMd(n, "two")], label: "second" });
    expect(s2).toMatchObject({ changed: true, created: false, skill: { version: 2 } });
    const s3 = await svc.save(a, id, { put: [file("extra.txt", "x")], remove: ["notes.md"] });
    expect(s3.skill).toMatchObject({ version: 3, fileCount: 2 });
    expect((await svc.versions(a, id)).map((v) => [v.number, v.label, v.fileCount])).toEqual([[3, "edited", 2], [2, "second", 2], [1, "created", 2]]);
    expect(await svc.compare(a, id, 1, 3)).toEqual([
      { path: "SKILL.md", status: "same", sizeBefore: expect.any(Number), sizeAfter: expect.any(Number) },
      { path: "extra.txt", status: "added", sizeBefore: null, sizeAfter: 1 },
      { path: "notes.md", status: "removed", sizeBefore: 4, sizeAfter: null },
    ].map((x) => (x.path === "SKILL.md" ? { ...x, status: "changed" } : x)));
    const diff = await svc.diffFile(a, id, "SKILL.md", 1, 2);
    expect(diff).toMatchObject({ binary: false });
    expect(diff.lines.filter((l) => l.t !== "same").map((l) => `${l.t}:${l.line}`)).toEqual(["del:one", "add:two"]);
    await expect(svc.save(a, id, { remove: ["missing.txt"] })).rejects.toThrow("not found");
  });

  it("restores an old version as a new one", async () => {
    const n = name("restore");
    const id = (await svc.push(a, [skillMd(n, "first")], { replace: false })).skill.id;
    await svc.save(a, id, { put: [skillMd(n, "second")] });
    const r = await svc.restore(a, id, 1);
    expect(r).toMatchObject({ changed: true, skill: { version: 3 } });
    expect((await svc.readFile(a, id, "SKILL.md")).text).toContain("first");
    expect((await svc.readFile(a, id, "SKILL.md", 2)).text).toContain("second");
    expect((await svc.versions(a, id))[0]!.label).toBe("restored from 1");
    await expect(svc.restore(a, id, 99)).rejects.toThrow("not found");
  });

  it("renames through SKILL.md and refuses taken names", async () => {
    const n1 = name("one");
    const n2 = name("two");
    const id1 = (await svc.push(a, [skillMd(n1)], { replace: false })).skill.id;
    await svc.push(a, [skillMd(n2)], { replace: false });
    await expect(svc.save(a, id1, { put: [skillMd(n2)] })).rejects.toThrow("already have a skill");
    const renamed = name("renamed");
    expect((await svc.save(a, id1, { put: [skillMd(renamed)] })).skill.name).toBe(renamed);
  });

  it("refuses invalid saves and leaves the skill as it was", async () => {
    const n = name("valid");
    const id = (await svc.push(a, [skillMd(n)], { replace: false })).skill.id;
    await expect(svc.save(a, id, { put: [file("SKILL.md", "no front matter")] })).rejects.toThrow("front matter");
    await expect(svc.save(a, id, { remove: ["SKILL.md"] })).rejects.toThrow("SKILL.md");
    await expect(svc.save(a, id, { put: [file("../x", "1")] })).rejects.toThrow(/\. or \.\./);
    expect((await svc.get(a, id)).skill.version).toBe(1);
  });

  it("pushes by name: creates, then replaces the whole folder", async () => {
    const n = name("push");
    const first = await svc.push(a, [skillMd(n), file("a.txt", "a"), file("b.txt", "b")], { replace: true });
    expect(first.created).toBe(true);
    const second = await svc.push(a, [skillMd(n, "new"), file("a.txt", "a")], { replace: true });
    expect(second).toMatchObject({ created: false, changed: true, skill: { version: 2, fileCount: 2, id: first.skill.id } });
    expect((await svc.push(a, [skillMd(n, "new"), file("a.txt", "a")], { replace: true })).changed).toBe(false);
  });

  it("duplicates under a new name and exports and imports zips", async () => {
    const n = name("orig");
    const id = (await svc.push(a, [skillMd(n, "Body"), file("docs/x.md", "x"), { path: "bin.dat", data: new Uint8Array([9, 0, 9]) }], { replace: false })).skill.id;
    const copyName = name("copy");
    const copy = await svc.duplicate(a, id, copyName);
    expect(copy.skill).toMatchObject({ name: copyName, fileCount: 3 });
    expect((await svc.readFile(a, copy.skill.id, "SKILL.md")).text).toContain(`name: ${copyName}`);
    await expect(svc.duplicate(a, id, copyName)).rejects.toThrow("already have a skill");

    const zip = await svc.exportZip(a, id);
    expect(zip.filename).toBe(`${n}.zip`);
    const other = await svc.importZip(b, zip.data, { replace: false });
    expect(other.skill).toMatchObject({ name: n, fileCount: 3 });
    expect((await svc.readFile(b, other.skill.id, "bin.dat")).base64).toBe(Buffer.from([9, 0, 9]).toString("base64"));
    await expect(svc.importZip(b, zip.data, { replace: false })).rejects.toThrow("already have a skill");
    expect((await svc.importZip(b, zip.data, { replace: true })).changed).toBe(false);
  });

  it("gives a bundle for the command line", async () => {
    const n = name("bundle");
    const id = (await svc.push(a, [skillMd(n), { path: "p.bin", data: new Uint8Array([0, 200]) }], { replace: false })).skill.id;
    const bundle = await svc.bundle(a, id);
    expect(bundle).toMatchObject({ name: n, version: 1 });
    expect(bundle.files.map((f) => [f.path, f.encoding])).toEqual([["SKILL.md", "utf8"], ["p.bin", "base64"]]);
  });

  it("assigns skills to your own projects only", async () => {
    const n = name("assigned");
    const id = (await svc.push(a, [skillMd(n)], { replace: false })).skill.id;
    const p1 = await projects.create(a, { name: "P1" });
    const p2 = await projects.create(a, { name: "P2" });
    const foreign = await projects.create(b, { name: "Theirs" });
    expect((await svc.setProjects(a, id, [p1.id, p2.id, p1.id])).projectIds.sort()).toEqual([p1.id, p2.id].sort());
    expect((await svc.list(a, { projectId: p1.id })).map((s) => s.id)).toEqual([id]);
    await expect(svc.setProjects(a, id, [foreign.id])).rejects.toThrow("not found");
    expect((await svc.setProjects(a, id, [p2.id])).projectIds).toEqual([p2.id]);
    expect(await svc.list(a, { projectId: p1.id })).toEqual([]);
    await projects.delete(a, p2.id);
    expect((await svc.get(a, id)).skill.projectIds).toEqual([]);
  });

  it("deletes with versions and unused content, and finds skills by search", async () => {
    const n = name("gone");
    const id = (await svc.push(a, [skillMd(n, "unique body text zebra"), file("only-here.txt", `secret-${n}`)], { replace: false })).skill.id;
    const index = new SqlSearchIndex(db);
    expect((await index.search(a, [n], { kinds: ["skill"], limit: 5 })).map((h) => h.id)).toEqual([id]);
    expect(await index.search(b, [n], { kinds: ["skill"], limit: 5 })).toEqual([]);
    await svc.delete(a, id);
    await expect(svc.get(a, id)).rejects.toThrow("not found");
    expect(await index.search(a, [n], { kinds: ["skill"], limit: 5 })).toEqual([]);
    const left = await db.kysely.selectFrom("skill_contents").select("sha256").where("owner_id", "=", a).execute();
    const sha = (await import("node:crypto")).createHash("sha256").update(`secret-${n}`).digest("hex");
    expect(left.map((r) => r.sha256)).not.toContain(sha);
  });

  it("keeps only the newest 50 versions", async () => {
    const n = name("many");
    const id = (await svc.push(a, [skillMd(n, "v1")], { replace: false })).skill.id;
    for (let i = 2; i <= 53; i++) await svc.save(a, id, { put: [skillMd(n, `v${i}`)] });
    const v = await svc.versions(a, id);
    expect(v).toHaveLength(50);
    expect([v[0]!.number, v[49]!.number]).toEqual([53, 4]);
    expect((await svc.readFile(a, id, "SKILL.md")).text).toContain("v53");
  }, 60_000);

  it("remembers the repository of each person and the folder of each skill", async () => {
    const repo = new SqlSkillStorageRepository(db);
    const skills = new SqlSkillRepository(db);
    const connections = new SqlGitHubConnectionRepository(db);
    const connectionId = ulid() as GitHubConnectionId;
    const now = new Date("2026-12-22T12:00:00.000Z");
    await connections.save({ id: connectionId, userId: b, githubUserId: ulid(), login: "bo", scopes: "repo", token: { ciphertext: "x", nonce: "y", keyVersion: 1 }, expiresAt: null, refreshToken: null, createdAt: now, updatedAt: now });
    const storage: SkillStorage = { ownerId: b, provider: "github", connectionId, repoId: "7", fullName: "bo/skills", branch: "main", private: true, url: "https://github.com/bo/skills", commit: null, checkedAt: null, error: null, problems: [], createdAt: now };
    expect(await repo.find(b)).toBeNull();
    await repo.save(storage);
    expect(await repo.find(b)).toEqual(storage);
    expect(await repo.find(a)).toBeNull();
    await repo.patch(b, { commit: "abc", checkedAt: now, error: "no", problems: [{ path: "x", message: "y" }] });
    expect(await repo.find(b)).toEqual({ ...storage, commit: "abc", checkedAt: now, error: "no", problems: [{ path: "x", message: "y" }] });
    await repo.save({ ...storage, repoId: "8", private: false });
    expect(await repo.find(b)).toMatchObject({ repoId: "8", private: false, commit: null });

    const id = (await svc.push(b, [skillMd(name("folder"))], { replace: false })).skill.id;
    expect((await skills.findById(b, id))!.path).toBeNull();
    await skills.setPath(a, id, "evil");
    await skills.setPath(b, id, "skills/folder");
    expect((await skills.findById(b, id))!.path).toBe("skills/folder");
    await skills.clearPaths(b);
    expect((await skills.findById(b, id))!.path).toBeNull();
    // Disconnecting the account ends the storage; the skills stay readable.
    await connections.delete(b, connectionId);
    expect(await repo.find(b)).toBeNull();
    expect(await skills.findById(b, id)).not.toBeNull();
  });
});
