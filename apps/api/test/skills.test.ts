import { afterEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { strToU8, unzipSync, zipSync } from "fflate";
import { agent, readyApp } from "./helpers";
import { connectAccount, skillDeps } from "./fake-git-host";

let app: INestApplication | null = null;
afterEach(async () => {
  await app?.close();
});

const md = (name: string, body = "Body") => `---\nname: ${name}\ndescription: Does ${name}\n---\n\n${body}\n`;
const rawZip = (entries: Record<string, Uint8Array>) => Buffer.from(zipSync(entries));

async function setup() {
  const { deps } = skillDeps();
  const { app: a, db } = await readyApp("open", { deps });
  app = a;
  const me = agent(a);
  await me.register("me@example.org");
  await me.post("/api/v1/skills/storage/repository", { connectionId: await connectAccount(a, me), name: "skills" }).expect(201);
  return { me, a, db };
}

describe("skills API", () => {
  it("needs a sign-in, also for large bodies", async () => {
    const { a } = await setup();
    await request(a.getHttpServer()).get("/api/v1/skills").expect(401);
    await request(a.getHttpServer()).post("/api/v1/skills/import").set("content-type", "application/zip").send(Buffer.alloc(2_000_000)).expect(401);
    await request(a.getHttpServer()).post("/api/v1/skills/push").send({ files: [] }).expect(401);
  });

  it("creates from a name and description, edits the file and keeps versions", async () => {
    const { me } = await setup();
    const created = await me.post("/api/v1/skills", { name: "release-notes", description: "Writes release notes" }).expect(201);
    expect(created.body).toMatchObject({ created: true, skill: { name: "release-notes", version: 1, fileCount: 1 } });
    const id = created.body.skill.id;

    const file = await me.get(`/api/v1/skills/${id}/file?path=SKILL.md`).expect(200);
    expect(file.body.text).toContain("name: release-notes");

    const edited = await me.patch(`/api/v1/skills/${id}`, { put: [{ path: "SKILL.md", content: md("release-notes", "Edited") }, { path: "ref/guide.md", content: "# Guide" }], label: "second" }).expect(200);
    expect(edited.body).toMatchObject({ changed: true, skill: { version: 2, fileCount: 2 } });
    expect((await me.get(`/api/v1/skills/${id}`)).body.files.map((f: { path: string }) => f.path)).toEqual(["SKILL.md", "ref/guide.md"]);
    expect((await me.get(`/api/v1/skills/${id}/versions`)).body.items.map((v: { number: number; label: string }) => [v.number, v.label])).toEqual([[2, "second"], [1, "created"]]);

    const cmp = await me.get(`/api/v1/skills/${id}/compare?from=1&to=2`).expect(200);
    expect(cmp.body.items.map((c: { path: string; status: string }) => [c.path, c.status])).toEqual([["SKILL.md", "changed"], ["ref/guide.md", "added"]]);
    const diff = await me.get(`/api/v1/skills/${id}/diff?path=SKILL.md&from=1&to=2`).expect(200);
    expect(diff.body.lines.some((l: { t: string; line: string }) => l.t === "add" && l.line === "Edited")).toBe(true);

    const restored = await me.post(`/api/v1/skills/${id}/restore`, { version: 1 }).expect(200);
    expect(restored.body.skill).toMatchObject({ version: 3, fileCount: 1 });
    await me.get(`/api/v1/skills/${id}?version=9`).expect(404);
    await me.get(`/api/v1/skills/${id}?version=abc`).expect(422);
  });

  it("explains validation errors with the file they concern", async () => {
    const { me } = await setup();
    const bad = await me.post("/api/v1/skills", { files: [{ path: "SKILL.md", content: "---\nname: Bad_Name\ndescription: x\n---\n" }] }).expect(422);
    expect(bad.body.detail ?? bad.body.title).toContain("name");
    expect(bad.body.errors?.[0] ?? bad.body.details?.[0]).toBeTruthy();
    await me.post("/api/v1/skills", { files: [{ path: "SKILL.md", content: md("ok") }, { path: "../evil", content: "x" }] }).expect(422);
    await me.post("/api/v1/skills", { files: [{ path: "SKILL.md", content: md("ok2"), contentBase64: "eA==" }] }).expect(422);
    await me.post("/api/v1/skills", { files: [{ path: "SKILL.md", contentBase64: "not base64!" }] }).expect(422);
    const v = await me.post("/api/v1/skills/validate", { files: [{ path: "SKILL.md", content: "---\nname: x\ndescription: d\n---\nSee [a](missing.md)" }] }).expect(200);
    expect(v.body.issues).toEqual([expect.objectContaining({ level: "warning", code: "missing_link" })]);
    expect((await me.get("/api/v1/skills")).body.items).toEqual([]);
  });

  it("warns about missing linked files but still saves", async () => {
    const { me } = await setup();
    const r = await me.post("/api/v1/skills", { files: [{ path: "SKILL.md", content: md("linker", "See [more](more.md)") }] }).expect(201);
    expect(r.body.issues).toEqual([expect.objectContaining({ code: "missing_link", path: "more.md" })]);
    expect((await me.get(`/api/v1/skills/${r.body.skill.id}`)).body.issues).toHaveLength(1);
  });

  it("carries binary files as base64 and never serves them as something runnable", async () => {
    const { me, a } = await setup();
    const r = await me.post("/api/v1/skills", { files: [{ path: "SKILL.md", content: md("bins") }, { path: "tool.sh", content: "rm -rf /" }, { path: "pic.png", contentBase64: Buffer.from([0x89, 0x50, 0, 1]).toString("base64") }] }).expect(201);
    const id = r.body.skill.id;
    expect((await me.get(`/api/v1/skills/${id}/file?path=pic.png`)).body).toMatchObject({ text: null, base64: "iVAAAQ==" });
    const exp = await me.a.get(`/api/v1/skills/${id}/export`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); }).expect(200);
    expect(exp.headers["content-type"]).toBe("application/zip");
    expect(exp.headers["content-disposition"]).toBe('attachment; filename="bins.zip"');
    expect(exp.headers["x-content-type-options"]).toBe("nosniff");
    const entries = unzipSync(new Uint8Array(exp.body));
    expect(Object.keys(entries).sort()).toEqual(["bins/SKILL.md", "bins/pic.png", "bins/tool.sh"]);
    void a;
  });

  it("imports a zip, with or without the top folder, and refuses unsafe ones", async () => {
    const { me } = await setup();
    const zip = "application/zip";
    const folder = await me.raw("/api/v1/skills/import", rawZip({ "my-skill/SKILL.md": strToU8(md("my-skill")), "my-skill/docs/a.md": strToU8("a"), "__MACOSX/my-skill/._SKILL.md": strToU8("junk") }), zip).expect(201);
    expect(folder.body.skill).toMatchObject({ name: "my-skill", fileCount: 2 });
    await me.raw("/api/v1/skills/import", rawZip({ "my-skill/SKILL.md": strToU8(md("my-skill")) }), zip).expect(409);
    const again = await me.raw("/api/v1/skills/import?replace=true", rawZip({ "SKILL.md": strToU8(md("my-skill", "changed")) }), zip).expect(201);
    expect(again.body).toMatchObject({ changed: true, created: false, skill: { version: 2, fileCount: 1 } });
    await me.raw("/api/v1/skills/import", rawZip({ "SKILL.md": strToU8(md("evil")), "../outside.txt": strToU8("x") }), zip).expect(422);
    await me.raw("/api/v1/skills/import", rawZip({ "notes.txt": strToU8("no skill file") }), zip).expect(422);
    await me.raw("/api/v1/skills/import", Buffer.from("this is not a zip"), zip).expect(422);
    await me.raw("/api/v1/skills/import", Buffer.alloc(0), zip).expect(422);
    expect((await me.get("/api/v1/skills")).body.items.map((x: { name: string }) => x.name)).toEqual(["my-skill"]);
  });

  it("round-trips export and import, and duplicates", async () => {
    const { me } = await setup();
    const r = await me.post("/api/v1/skills", { files: [{ path: "SKILL.md", content: md("orig") }, { path: "a/b.txt", content: "b" }] }).expect(201);
    const exp = await me.a.get(`/api/v1/skills/${r.body.skill.id}/export`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
    const dup = await me.post(`/api/v1/skills/${r.body.skill.id}/duplicate`, { name: "copy" }).expect(201);
    expect(dup.body.skill).toMatchObject({ name: "copy", fileCount: 2 });
    await me.del(`/api/v1/skills/${r.body.skill.id}`).expect(204);
    const back = await me.raw("/api/v1/skills/import", Buffer.from(exp.body), "application/zip").expect(201);
    expect(back.body.skill).toMatchObject({ name: "orig", fileCount: 2 });
    await me.post(`/api/v1/skills/${dup.body.skill.id}/duplicate`, { name: "Bad Name" }).expect(422);
  });

  it("keeps skills private between people and assigns them to own projects", async () => {
    const { me, a } = await setup();
    const other = agent(a);
    await other.register("other@example.org");
    const s = await me.post("/api/v1/skills", { name: "mine", description: "d" }).expect(201);
    const id = s.body.skill.id;
    await other.get(`/api/v1/skills/${id}`).expect(404);
    await other.patch(`/api/v1/skills/${id}`, { remove: ["SKILL.md"] }).expect(404);
    await other.del(`/api/v1/skills/${id}`).expect(404);
    await other.get(`/api/v1/skills/${id}/export`).expect(404);
    expect((await other.get("/api/v1/skills")).body.items).toEqual([]);

    const p = (await me.post("/api/v1/projects", { name: "Site" })).body;
    const foreign = (await other.post("/api/v1/projects", { name: "Theirs" })).body;
    const put = await me.put(`/api/v1/skills/${id}/projects`, { projectIds: [p.id] }).expect(200);
    expect(put.body.projectIds).toEqual([p.id]);
    expect((await me.get(`/api/v1/skills?project=${p.id}`)).body.items.map((x: { id: string }) => x.id)).toEqual([id]);
    await me.put(`/api/v1/skills/${id}/projects`, { projectIds: [foreign.id] }).expect(404);
  });

  it("is found by the search", async () => {
    const { me } = await setup();
    await me.post("/api/v1/skills", { name: "quokka-helper", description: "Finds quokkas" }).expect(201);
    const hits = (await me.get("/api/v1/search?q=quokka&kind=skill")).body.items;
    expect(hits).toEqual([expect.objectContaining({ kind: "skill", title: "quokka-helper" })]);
  });

  it("rejects state changes without the CSRF token for browser sessions", async () => {
    const { me } = await setup();
    await me.post("/api/v1/skills", { name: "x-skill", description: "d" }, false).expect(403);
  });
});

describe("personal access tokens", () => {
  it("are made once, listed without the secret and revoked", async () => {
    const { me } = await setup();
    const made = await me.post("/api/v1/tokens", { name: "laptop", scope: "skills" }).expect(201);
    expect(made.body.token).toMatch(/^qs_pat_[A-Za-z0-9_-]{43}$/);
    const list = await me.get("/api/v1/tokens").expect(200);
    expect(list.body.items).toEqual([expect.objectContaining({ name: "laptop", scope: "skills", prefix: made.body.token.slice(0, 13) })]);
    expect(JSON.stringify(list.body)).not.toContain(made.body.token);
    expect(JSON.stringify(list.body)).not.toContain("tokenHash");
    await me.post("/api/v1/tokens", { name: "", scope: "skills" }).expect(422);
    await me.post("/api/v1/tokens", { name: "x", scope: "root" }).expect(422);
    await me.post("/api/v1/tokens", { name: "x", scope: "full", expiresInDays: 0 }).expect(422);
    await me.del(`/api/v1/tokens/${made.body.meta.id}`).expect(204);
    await me.del(`/api/v1/tokens/${made.body.meta.id}`).expect(404);
    await request(app!.getHttpServer()).get("/api/v1/skills").set("authorization", `Bearer ${made.body.token}`).expect(401);
  });

  it("let a program use skills without a browser session or CSRF token", async () => {
    const { me, a } = await setup();
    const { token } = (await me.post("/api/v1/tokens", { name: "cli", scope: "skills" })).body;
    const call = () => request(a.getHttpServer());
    const pushed = await call().post("/api/v1/skills/push").set("authorization", `Bearer ${token}`).send({ files: [{ path: "SKILL.md", content: md("from-cli") }, { path: "x.bin", contentBase64: "AAEC" }] }).expect(200);
    expect(pushed.body).toMatchObject({ created: true, skill: { name: "from-cli" } });
    const bundle = await call().get(`/api/v1/skills/${pushed.body.skill.id}/bundle`).set("authorization", `Bearer ${token}`).expect(200);
    expect(bundle.body.files.map((f: { path: string; encoding: string }) => [f.path, f.encoding])).toEqual([["SKILL.md", "utf8"], ["x.bin", "base64"]]);
    const again = await call().post("/api/v1/skills/push").set("authorization", `Bearer ${token}`).send({ files: [{ path: "SKILL.md", content: md("from-cli") }, { path: "x.bin", contentBase64: "AAEC" }] }).expect(200);
    expect(again.body.changed).toBe(false);
    expect((await me.get("/api/v1/tokens")).body.items[0].lastUsedAt).not.toBeNull();
  });

  it("are limited by scope and can never manage tokens or the sign-in", async () => {
    const { me, a } = await setup();
    const skills = (await me.post("/api/v1/tokens", { name: "s", scope: "skills" })).body.token;
    const full = (await me.post("/api/v1/tokens", { name: "f", scope: "full" })).body.token;
    const get = (url: string, token: string) => request(a.getHttpServer()).get(url).set("authorization", `Bearer ${token}`);
    await get("/api/v1/projects", skills).expect(403);
    await get("/api/v1/projects", full).expect(200);
    await get("/api/v1/tokens", full).expect(403);
    await get("/api/v1/me/sessions", full).expect(403);
    await get("/api/v1/me", full).expect(200);
    await request(a.getHttpServer()).post("/api/v1/tokens").set("authorization", `Bearer ${full}`).send({ name: "evil", scope: "full" }).expect(403);
    await get("/api/v1/skills", "qs_pat_wrong").expect(401);
    await get("/api/v1/skills", "not-a-token").expect(401);
    // A bad token on a public route does not get in the way of public use.
    await get("/healthz", "qs_pat_wrong").expect(200);
  });

  it("stop working when they expire", async () => {
    const { me, a, db } = await setup();
    const { token } = (await me.post("/api/v1/tokens", { name: "short", scope: "skills", expiresInDays: 1 })).body;
    const use = () => request(a.getHttpServer()).get("/api/v1/skills").set("authorization", `Bearer ${token}`);
    await use().expect(200);
    await db.kysely.updateTable("api_tokens").set({ expires_at: new Date(Date.now() - 1000).toISOString() }).execute();
    await use().expect(401);
  });

  it("are limited in number", async () => {
    const { me } = await setup();
    for (let i = 0; i < 20; i++) await me.post("/api/v1/tokens", { name: `t${i}`, scope: "skills" }).expect(201);
    await me.post("/api/v1/tokens", { name: "one too many", scope: "skills" }).expect(409);
  });
});
