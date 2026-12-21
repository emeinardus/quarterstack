import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { demoCommand } from "../../cli/src/demo";
import { type SkillsDeps } from "../../cli/src/skills";
import { agent, readyApp } from "./helpers";

let app: INestApplication | null = null;
afterEach(async () => {
  await app?.close();
});

async function setup() {
  const { app: a } = await readyApp("open");
  app = a;
  await a.listen(0, "127.0.0.1");
  const url = (await a.getUrl()).replace("[::1]", "127.0.0.1");
  const me = agent(a);
  await me.register("demo@example.org");
  const { token } = (await me.post("/api/v1/tokens", { name: "cli", scope: "full" })).body;
  const lines: string[] = [];
  const errs: string[] = [];
  const io = { out: (l: string) => lines.push(l), err: (l: string) => errs.push(l) };
  const deps: SkillsDeps = { fetch: globalThis.fetch as never, env: { QD_URL: url, QD_TOKEN: token }, credentialsFile: join(mkdtempSync(join(tmpdir(), "qd-demo-")), "c.json") };
  return { me, io, lines, errs, deps };
}

describe("qd demo", () => {
  it("loads examples, refuses to load twice, and removes them again", async () => {
    const s = await setup();
    const mine = await s.me.post("/api/v1/projects", { name: "My own project" });
    expect(mine.status).toBe(201);

    const code = await demoCommand(s.io, ["load"], s.deps);
    expect(s.errs).toEqual([]);
    expect(code).toBe(0);
    expect(s.lines.at(-1)).toContain("Loaded 3 projects, 8 tasks and 2 notes");
    const projects = (await s.me.get("/api/v1/projects")).body.items as { id: string; name: string }[];
    expect(projects.map((p) => p.name).sort()).toEqual(["Demo: Home server", "Demo: Reduce on-call noise", "Demo: Ship version 1.0", "My own project"]);
    const tasks = (await s.me.get(`/api/v1/tasks?project=${projects.find((p) => p.name === "Demo: Ship version 1.0")!.id}`)).body.items;
    expect(tasks).toHaveLength(4);

    expect(await demoCommand(s.io, ["load"], s.deps)).toBe(1);
    expect(s.errs.at(-1)).toContain("already loaded");

    expect(await demoCommand(s.io, ["remove"], s.deps)).toBe(0);
    expect(s.lines.at(-1)).toContain("Removed 3 demo project(s)");
    const after = (await s.me.get("/api/v1/projects")).body.items as { name: string }[];
    expect(after.map((p) => p.name)).toEqual(["My own project"]);
    expect((await s.me.get("/api/v1/notes")).body.items).toHaveLength(0);

    // The example areas are reused, not duplicated, when the demo is loaded again.
    expect(await demoCommand(s.io, ["load"], s.deps)).toBe(0);
    const areas = (await s.me.get("/api/v1/areas")).body as { name: string }[];
    expect(areas.filter((a) => a.name.startsWith("Demo: "))).toHaveLength(2);
  });

  it("needs a sign-in and knows its two commands", async () => {
    const s = await setup();
    const noLogin = { ...s.deps, env: {} };
    expect(await demoCommand(s.io, ["load"], noLogin)).toBe(1);
    expect(s.errs.at(-1)).toContain("Not signed in");
    expect(await demoCommand(s.io, ["nope"], s.deps)).toBe(1);
    expect(await demoCommand(s.io, [], s.deps)).toBe(0);
  });
});
