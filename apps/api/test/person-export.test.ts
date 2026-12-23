import { strFromU8, unzipSync } from "fflate";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { agent, readyApp } from "./helpers";

const bytes = (res: request.Response) => new Uint8Array(res.body as Buffer);
const binary = (r: request.Test) => r.buffer(true).parse((res, done) => {
  const parts: Buffer[] = [];
  res.on("data", (c: Buffer) => parts.push(c));
  res.on("end", () => done(null, Buffer.concat(parts)));
});

describe("personal export", () => {
  it("holds everything of one person, nothing of others and no secrets", async () => {
    const { app } = await readyApp("open");
    const ana = agent(app);
    const bob = agent(app);
    await ana.register("ana@example.org");
    await bob.register("bob@example.org");
    const project = (await ana.post("/api/v1/projects", { name: "Website" }).expect(201)).body;
    await ana.post("/api/v1/tasks", { projectId: project.id, title: '=HYPERLINK("x")', description: "a, b" }).expect(201);
    await ana.post("/api/v1/notes", { title: "Plan: A/B?", body: "# Hello #idea\n\nSee [[Other]]", projectId: project.id }).expect(201);
    await ana.post("/api/v1/notes", { title: "Plan  A B", body: "second" }).expect(201);
    await ana.post("/api/v1/tokens", { name: "laptop", scope: "read" });
    await bob.post("/api/v1/notes", { title: "Secret of Bob" }).expect(201);

    const res = await binary(ana.get("/api/v1/me/export?language=de")).expect(200);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="quarterstack-\d{4}-\d\d-\d\d\.zip"/);
    const files = unzipSync(bytes(res));
    expect(Object.keys(files).sort()).toEqual(["README.txt", "bookmarks.csv", "data.json", "notes/Plan A B (2).md", "notes/Plan A B.md", "tasks.csv"]);
    expect(strFromU8(files["README.txt"]!)).toContain("Deine Daten");
    const note = Object.values(files).map((f) => strFromU8(f)).find((t) => t.includes("See [[Other]]") && t.startsWith("---"))!;
    expect(note).toContain('project: "Website"');
    expect(note).toContain('tags: ["idea"]');
    expect(strFromU8(files["tasks.csv"]!)).toContain(`Website,"'=HYPERLINK(""x"")",open`);
    const raw = strFromU8(files["data.json"]!);
    expect(JSON.parse(raw)).toMatchObject({ quarterstack: "personal-export", projects: [{ name: "Website" }] });
    for (const secret of ["Secret of Bob", "bob@example.org", "password_hash", "token_hash", "ciphertext", "plain:"]) expect(raw).not.toContain(secret);
    await request(app.getHttpServer()).get("/api/v1/me/export").expect(401);
    await app.close();
  });
});

describe("time zone", () => {
  it("counts as confirmed once the person said so, and the digest starts with it", async () => {
    const { app } = await readyApp("open");
    const ana = agent(app);
    expect((await ana.register("ana@example.org")).body.user).toMatchObject({ timezone: "UTC", timezoneConfirmed: false });
    await ana.patch("/api/v1/me", { name: "Ana" }).expect(200);
    expect((await ana.get("/api/v1/auth/status")).body.user.timezoneConfirmed).toBe(false);
    await ana.patch("/api/v1/me", { timezone: "Europe/Berlin" }).expect(200);
    expect((await ana.get("/api/v1/auth/status")).body.user).toMatchObject({ timezone: "Europe/Berlin", timezoneConfirmed: true });
    expect((await ana.get("/api/v1/digest")).body.timezone).toBe("Europe/Berlin");
    const days = (await ana.get("/api/v1/reports/standup/days?days=2").expect(200)).body;
    expect(days.days).toHaveLength(2);
    expect(days.days[0]).toMatchObject({ date: days.today, entries: [], complete: true });
    await ana.get("/api/v1/reports/standup/days?days=x").expect(422);
    await app.close();
  });
});
