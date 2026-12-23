import { afterEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { agent, readyApp } from "./helpers";
import { connectAccount, FakeGitHost, skillDeps } from "./fake-git-host";

let app: INestApplication | null = null;
afterEach(async () => {
  await app?.close();
});

const md = (name: string, body = "Body") => `---\nname: ${name}\ndescription: Does ${name}\n---\n\n${body}\n`;

async function setup(prepare: (git: FakeGitHost) => void = () => undefined) {
  const { git, deps } = skillDeps();
  prepare(git);
  const r = await readyApp("open", { deps });
  app = r.app;
  const me = agent(app);
  await me.register("me@example.org");
  const connectionId = await connectAccount(app, me);
  const use = (fullName: string) => me.post("/api/v1/skills/storage", { connectionId, fullName });
  const names = async () => (await me.get("/api/v1/skills")).body.items.map((s: { name: string }) => s.name);
  const create = (name: string) => me.post("/api/v1/skills", { name, description: `Does ${name}` });
  return { git, me, db: r.db, app: r.app, connectionId, use, names, create };
}

describe("skills repository", () => {
  it("needs a repository before anything can be written", async () => {
    const { me, create } = await setup();
    expect((await me.get("/api/v1/skills/storage").expect(200)).body).toEqual({ connected: false, storage: null, unsaved: 0 });
    const r = await create("early").expect(409);
    expect(r.body.detail).toContain("choose a repository");
    expect((await me.get("/api/v1/skills")).body.items).toEqual([]);
  });

  it("creates a private repository, starts it and commits every change", async () => {
    const { git, me, connectionId, create } = await setup();
    const r = await me.post("/api/v1/skills/storage/repository", { connectionId, name: "my-skills" }).expect(201);
    expect(r.body).toMatchObject({ connected: true, storage: { provider: "github", fullName: "ana/my-skills", private: true, branch: "main", url: "https://github.com/ana/my-skills", error: null, problems: [] } });
    expect(JSON.stringify(r.body)).not.toContain("tok");
    expect(Object.keys(git.files("ana/my-skills"))).toEqual(["README.md"]);

    const id = (await create("notes").expect(201)).body.skill.id;
    expect(git.files("ana/my-skills")["skills/notes/SKILL.md"]).toContain("name: notes");
    await me.patch(`/api/v1/skills/${id}`, { put: [{ path: "ref/a.md", content: "A" }, { path: "logo.bin", contentBase64: "AP8B" }], label: "adds a reference" }).expect(200);
    expect(Object.keys(git.files("ana/my-skills"))).toEqual(["README.md", "skills/notes/SKILL.md", "skills/notes/logo.bin", "skills/notes/ref/a.md"]);
    await me.patch(`/api/v1/skills/${id}`, { remove: ["ref/a.md"] }).expect(200);
    await me.patch(`/api/v1/skills/${id}`, { put: [{ path: "SKILL.md", content: md("better-notes") }] }).expect(200);
    expect(Object.keys(git.files("ana/my-skills"))).toEqual(["README.md", "skills/better-notes/SKILL.md", "skills/better-notes/logo.bin"]);
    const commits = git.log("ana/my-skills").length;
    await me.patch(`/api/v1/skills/${id}`, { put: [{ path: "SKILL.md", content: md("better-notes") }] }).expect(200);
    expect(git.log("ana/my-skills").length).toBe(commits); // the same again is no commit
    await me.del(`/api/v1/skills/${id}`).expect(204);
    expect(Object.keys(git.files("ana/my-skills"))).toEqual(["README.md"]);
    expect(git.log("ana/my-skills")).toEqual(["Delete skill better-notes", "Rename skill notes to better-notes", "Update skill notes", "Update skill notes\n\nadds a reference", "Add skill notes", "Start the skills repository"]);
  });

  it("takes over the skills of a repository that has some, and says what it cannot use", async () => {
    const { git, me, use, names, create } = await setup((g) => {
      g.repo("ana/tools", { private: false });
      g.push("ana/tools", {
        "README.md": "x",
        "alpha/SKILL.md": md("alpha"),
        "alpha/run.sh": "#!/bin/sh",
        "alpha/.gitkeep": "",
        "alpha/link": { link: "/etc/passwd" },
        "alpha/inner/SKILL.md": md("inner"),
        "beta/SKILL.md": md("beta"),
        "beta2/SKILL.md": md("beta"),
        "broken/SKILL.md": "no front matter",
        ".claude/skills/gamma/SKILL.md": md("gamma"),
      });
    });
    const r = await use("ana/tools").expect(200);
    expect(await names()).toEqual(["alpha", "beta", "gamma"]);
    expect(r.body.storage.problems.map((p: { path: string }) => p.path)).toEqual(["beta2", "broken/SKILL.md"]);
    const alpha = (await me.get("/api/v1/skills")).body.items[0];
    expect((await me.get(`/api/v1/skills/${alpha.id}`)).body.files.map((f: { path: string }) => f.path)).toEqual(["SKILL.md", "inner/SKILL.md", "run.sh"]);
    // New ones go where most are, and what Quarterstack does not show survives an edit and a rename.
    await create("delta").expect(201);
    expect(git.files("ana/tools")["delta/SKILL.md"]).toBeTruthy();
    await me.patch(`/api/v1/skills/${alpha.id}`, { put: [{ path: "SKILL.md", content: md("omega") }, { path: "run.sh", content: "#!/bin/sh\nls" }] }).expect(200);
    const files = git.files("ana/tools");
    expect(Object.keys(files).filter((p) => p.startsWith("omega/"))).toEqual(["omega/.gitkeep", "omega/SKILL.md", "omega/inner/SKILL.md", "omega/link", "omega/run.sh"]);
    expect(Object.keys(files).some((p) => p.startsWith("alpha/"))).toBe(false);
    expect([git.mode("ana/tools", "omega/run.sh"), git.mode("ana/tools", "omega/link")]).toEqual(["100755", "120000"]);
    expect(files["broken/SKILL.md"]).toBe("no front matter");
  });

  it("follows changes made on GitHub: edits, moves, renames and deletions, keeping the skill's identity", async () => {
    const { git, me, use, names } = await setup((g) => {
      g.repo("ana/s");
      g.push("ana/s", { "skills/a/SKILL.md": md("a"), "skills/b/SKILL.md": md("b"), "skills/c/SKILL.md": md("c") });
    });
    await use("ana/s").expect(200);
    const ids = Object.fromEntries((await me.get("/api/v1/skills")).body.items.map((s: { name: string; id: string }) => [s.name, s.id]));
    git.push("ana/s", { "skills/a/SKILL.md": md("b"), "skills/b/SKILL.md": md("d"), "skills/c/SKILL.md": null, "more/c/SKILL.md": md("c") });
    await me.post("/api/v1/skills/storage/sync", {}).expect(200);
    const now = Object.fromEntries((await me.get("/api/v1/skills")).body.items.map((s: { name: string; id: string }) => [s.name, s.id]));
    expect(now).toEqual({ b: ids.a, c: ids.c, d: ids.b });
    git.push("ana/s", { "more/c/SKILL.md": null });
    await me.post("/api/v1/skills/storage/sync", {}).expect(200);
    expect(await names()).toEqual(["b", "d"]);
    // Broken on GitHub: reported, the last good copy stays.
    git.push("ana/s", { "skills/a/SKILL.md": "oops" });
    expect((await me.post("/api/v1/skills/storage/sync", {}).expect(200)).body.storage.problems).toHaveLength(1);
    expect(await names()).toEqual(["b", "d"]);
    const before = git.requests.length;
    await me.post("/api/v1/skills/storage/sync", {}).expect(200);
    expect(git.requests.length - before).toBe(1); // nothing new costs one question
  });

  it("does not overwrite what somebody changed on GitHub meanwhile, and gets along with a commit in the same second", async () => {
    const { git, me, use, create } = await setup((g) => void g.repo("ana/s"));
    await use("ana/s").expect(200);
    const id = (await create("x").expect(201)).body.skill.id;
    git.push("ana/s", { "skills/x/SKILL.md": md("x", "from GitHub") });
    const r = await me.patch(`/api/v1/skills/${id}`, { put: [{ path: "SKILL.md", content: md("x", "mine") }], base: 1 }).expect(409);
    expect(r.body.detail).toContain("changed elsewhere");
    expect(git.files("ana/s")["skills/x/SKILL.md"]).toContain("from GitHub");
    git.beforeMove = () => git.push("ana/s", { "other.txt": "hi" });
    await me.patch(`/api/v1/skills/${id}`, { put: [{ path: "SKILL.md", content: md("x", "mine") }], base: 2 }).expect(200);
    expect(git.files("ana/s")).toMatchObject({ "other.txt": "hi", "skills/x/SKILL.md": md("x", "mine") });
  });

  it("copies skills along when another repository is chosen; the old one stays as it is", async () => {
    const { git, me, use, names, create } = await setup((g) => {
      g.repo("ana/one");
      g.repo("ana/two");
      g.push("ana/two", { "skills/same/SKILL.md": md("same", "two"), "skills/there/SKILL.md": md("there") });
    });
    await use("ana/one").expect(200);
    await create("same").expect(201);
    await create("mine").expect(201);
    const old = git.files("ana/one");
    expect((await use("ana/two").expect(200)).body).toMatchObject({ connected: true, unsaved: 0 });
    expect(await names()).toEqual(["mine", "same", "there"]);
    expect(git.files("ana/two")["skills/same/SKILL.md"]).toContain("two");
    expect(git.files("ana/two")["skills/mine/SKILL.md"]).toBeTruthy();
    expect(git.files("ana/one")).toEqual(old);
    expect((await me.get("/api/v1/skills/storage")).body.storage.fullName).toBe("ana/two");
  });

  it("explains what goes wrong and never shows the token", async () => {
    const { git, me, connectionId, use, create } = await setup((g) => {
      g.repo("ana/read", { push: false });
      g.repo("ana/old", { archived: true });
      g.repo("ana/locked");
      g.push("ana/locked", { "README.md": "x" });
      g.repos.get("ana/locked")!.protected = true;
    });
    expect((await use("ana/read").expect(422)).body.detail).toContain("may not write");
    expect((await use("ana/old").expect(422)).body.detail).toContain("archived");
    expect((await use("ana/none").expect(422)).body.detail).toContain("does not exist");
    await use("../evil").expect(422);
    await use("ana/..").expect(422);
    expect((await me.post("/api/v1/skills/storage/repository", { connectionId, name: "locked" }).expect(422)).body.detail).toContain("already have a repository");
    await me.post("/api/v1/skills/storage/repository", { connectionId, name: "a b" }).expect(422);
    git.mayCreate = false;
    expect((await me.post("/api/v1/skills/storage/repository", { connectionId, name: "new" }).expect(409)).body.detail).toContain("choose it from the list");
    await use("ana/locked").expect(200);
    expect((await create("x").expect(409)).body.detail).toContain("protected");
    expect((await me.get("/api/v1/skills")).body.items).toEqual([]);
    git.token = "revoked";
    const r = await me.post("/api/v1/skills/storage/sync", {}).expect(409);
    expect(r.body.detail).toContain("connect the account again");
    const seen = (await me.get("/api/v1/skills/storage")).body;
    expect(seen.storage.error).toContain("connect the account again");
    expect(JSON.stringify(seen)).not.toContain('"tok"');
  });

  it("belongs to one person, and only a browser may choose or create", async () => {
    const { git, me, app: a, connectionId, use, create } = await setup((g) => void g.repo("ana/s"));
    await use("ana/s").expect(200);
    await create("mine").expect(201);
    const bo = agent(a);
    await bo.register("bo@example.org");
    expect((await bo.get("/api/v1/skills/storage")).body.connected).toBe(false);
    await bo.post("/api/v1/skills/storage", { connectionId, fullName: "ana/s" }).expect(404);
    const { token } = (await me.post("/api/v1/tokens", { name: "cli", scope: "skills" })).body;
    const cli = (method: "post", url: string, body: object) => request(a.getHttpServer())[method](url).set("authorization", `Bearer ${token}`).send(body);
    await cli("post", "/api/v1/skills/storage", { connectionId, fullName: "ana/s" }).expect(403);
    await cli("post", "/api/v1/skills/storage/repository", { connectionId, name: "n" }).expect(403);
    git.push("ana/s", { "skills/new/SKILL.md": md("new") });
    await cli("post", "/api/v1/skills/storage/sync", {}).expect(200);
    expect((await me.get("/api/v1/skills")).body.items).toHaveLength(2);
  });

  it("keeps the copy readable when the GitHub account is disconnected, and puts it into the next repository", async () => {
    const { git, me, app: a, connectionId, use, create } = await setup((g) => void g.repo("ana/s"));
    await use("ana/s").expect(200);
    await create("kept").expect(201);
    await me.del(`/api/v1/github/connections/${connectionId}`).expect(204);
    expect((await me.get("/api/v1/skills/storage")).body).toMatchObject({ connected: false, unsaved: 1 });
    expect((await me.get("/api/v1/skills")).body.items).toHaveLength(1);
    await create("no").expect(409);
    git.repo("ana/next");
    await me.post("/api/v1/skills/storage", { connectionId: await connectAccount(a, me), fullName: "ana/next" }).expect(200);
    expect(Object.keys(git.files("ana/next"))).toContain("skills/kept/SKILL.md");
  });
});
