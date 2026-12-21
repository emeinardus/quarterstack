// SPDX-License-Identifier: AGPL-3.0-only
import type { Io } from "./commands";
import { call, loadCredentials, NOT_SIGNED_IN, type SkillsDeps } from "./skills";

/** Everything the demo makes starts with this, so it can be found and removed again. */
export const DEMO_PREFIX = "Demo: ";

interface Item {
  id: string;
  name?: string;
  title?: string;
}

const AREAS = ["Work", "Side projects"];
const PROJECTS = [
  { name: "Ship version 1.0", area: "Work", description: "A release with a checklist, to see tasks, due dates and priorities.", tasks: [["Write the release notes", "open", "high"], ["Run the full test suite", "in_progress", "high"], ["Tag the release", "open", "medium"], ["Announce it", "open", "low"]] },
  { name: "Reduce on-call noise", area: "Work", description: "Fewer alerts, better runbooks.", tasks: [["List the alerts that fired last month", "done", "medium"], ["Delete alerts nobody acted on", "open", "medium"]] },
  { name: "Home server", area: "Side projects", description: "A small server at home for backups and experiments.", tasks: [["Choose the hardware", "done", "low"], ["Set up nightly backups", "open", "medium"]] },
] as const;
const NOTES = [
  { title: "Welcome to Quarterdeck", body: "This is demo data. Notes are Markdown and can link to each other, like [[Demo: Release checklist]].\n\n- Projects hold tasks\n- Notes hold what you learn\n- The inbox catches everything else\n\nRemove all of it with `qd demo remove`." },
  { title: "Release checklist", body: "1. Tests green\n2. Notes written\n3. Tag and publish\n\nBack to [[Demo: Welcome to Quarterdeck]]." },
];

function day(offset: number): string {
  const d = new Date(Date.now() + offset * 86_400_000);
  return d.toISOString().slice(0, 10);
}

async function all(deps: SkillsDeps, creds: { url: string; token: string }, path: string): Promise<Item[]> {
  return (await call<{ items: Item[] }>(creds, deps, `${path}${path.includes("?") ? "&" : "?"}limit=200`)).items;
}

/** qd demo <load|remove>: fills a fresh instance with a few areas, projects, tasks and notes, or takes them out again. */
export async function demoCommand(io: Io, args: string[], deps: SkillsDeps): Promise<number> {
  const sub = args[0];
  if (sub !== "load" && sub !== "remove") {
    io.out(["Usage:", "  qd demo load     Add a few example areas, projects, tasks and notes (all named \"Demo: …\")", "  qd demo remove   Remove the example projects, tasks and notes again"].join("\n"));
    return sub === undefined || sub === "help" ? 0 : 1;
  }
  const creds = loadCredentials(deps);
  if (!creds) {
    io.err(NOT_SIGNED_IN);
    return 1;
  }
  try {
    const projects = (await all(deps, creds, "/projects")).filter((p) => p.name?.startsWith(DEMO_PREFIX));
    const notes = (await all(deps, creds, "/notes")).filter((n) => n.title?.startsWith(DEMO_PREFIX));
    if (sub === "remove") {
      for (const p of projects) await call(creds, deps, `/projects/${p.id}`, { method: "DELETE" });
      for (const n of notes) await call(creds, deps, `/notes/${n.id}`, { method: "DELETE" });
      io.out(`Removed ${projects.length} demo project(s) with their tasks and ${notes.length} demo note(s). Demo areas stay; they are empty and harmless.`);
      return 0;
    }
    if (projects.length > 0 || notes.length > 0) {
      io.err("The demo is already loaded. Run `qd demo remove` first.");
      return 1;
    }
    const existing = await call<Item[]>(creds, deps, "/areas");
    const areaId = new Map<string, string>();
    for (const name of AREAS) {
      const full = DEMO_PREFIX + name;
      const found = existing.find((a) => a.name === full);
      areaId.set(name, found ? found.id : (await call<Item>(creds, deps, "/areas", { method: "POST", body: { name: full } })).id);
    }
    let tasks = 0;
    for (const [i, p] of PROJECTS.entries()) {
      const project = await call<Item>(creds, deps, "/projects", { method: "POST", body: { name: DEMO_PREFIX + p.name, description: p.description, areaId: areaId.get(p.area), status: "active", targetDate: day(14 + i * 14) } });
      for (const [n, [title, status, priority]] of p.tasks.entries()) {
        await call(creds, deps, "/tasks", { method: "POST", body: { projectId: project.id, title, status, priority, dueDate: status === "done" ? null : day(2 + n * 3) } });
        tasks++;
      }
    }
    for (const n of NOTES) await call(creds, deps, "/notes", { method: "POST", body: { title: DEMO_PREFIX + n.title, body: n.body } });
    io.out(`Loaded ${PROJECTS.length} projects, ${tasks} tasks and ${NOTES.length} notes. Everything is named "Demo: …". Undo with: qd demo remove`);
    return 0;
  } catch (e) {
    io.err(`Failed: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}
