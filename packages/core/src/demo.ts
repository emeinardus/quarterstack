// SPDX-License-Identifier: AGPL-3.0-only
// Example data for a fresh instance. Used by `qd demo` and by the web app, so both make and remove the same things.
// No imports: the web app bundles this file as it is.

/** Everything the demo makes starts with this, so it can be found and removed again. */
export const DEMO_PREFIX = "Demo: ";

/** One request to the Quarterdeck API; the path starts after /api/v1. */
export type DemoCall = <T>(path: string, options?: { method?: "POST" | "DELETE"; body?: unknown }) => Promise<T>;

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
  { title: "Welcome to Quarterdeck", body: "This is demo data. Notes are Markdown and can link to each other, like [[Demo: Release checklist]].\n\n- Projects hold tasks\n- Notes hold what you learn\n- The inbox catches everything else" },
  { title: "Release checklist", body: "1. Tests green\n2. Notes written\n3. Tag and publish\n\nBack to [[Demo: Welcome to Quarterdeck]]." },
];

function day(offset: number): string {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

/** The demo projects and notes that exist now. */
export async function findDemo(call: DemoCall): Promise<{ projects: string[]; notes: string[] }> {
  const projects = (await call<{ items: Item[] }>("/projects?limit=200")).items.filter((p) => p.name?.startsWith(DEMO_PREFIX));
  const notes = (await call<{ items: Item[] }>("/notes?limit=200")).items.filter((n) => n.title?.startsWith(DEMO_PREFIX));
  return { projects: projects.map((p) => p.id), notes: notes.map((n) => n.id) };
}

/** Removes the demo projects (with their tasks) and notes. Demo areas stay; they are empty and harmless. */
export async function removeDemo(call: DemoCall): Promise<{ projects: number; notes: number }> {
  const found = await findDemo(call);
  for (const id of found.projects) await call(`/projects/${id}`, { method: "DELETE" });
  for (const id of found.notes) await call(`/notes/${id}`, { method: "DELETE" });
  return { projects: found.projects.length, notes: found.notes.length };
}

/** Adds the demo; answers null when it is already there, so it is never added twice. */
export async function loadDemo(call: DemoCall): Promise<{ projects: number; tasks: number; notes: number } | null> {
  const found = await findDemo(call);
  if (found.projects.length > 0 || found.notes.length > 0) return null;
  const existing = await call<Item[]>("/areas");
  const areaId = new Map<string, string>();
  for (const name of AREAS) {
    const full = DEMO_PREFIX + name;
    areaId.set(name, existing.find((a) => a.name === full)?.id ?? (await call<Item>("/areas", { method: "POST", body: { name: full } })).id);
  }
  let tasks = 0;
  for (const [i, p] of PROJECTS.entries()) {
    const project = await call<Item>("/projects", { method: "POST", body: { name: DEMO_PREFIX + p.name, description: p.description, areaId: areaId.get(p.area), status: "active", targetDate: day(14 + i * 14) } });
    for (const [n, [title, status, priority]] of p.tasks.entries()) {
      await call("/tasks", { method: "POST", body: { projectId: project.id, title, status, priority, dueDate: status === "done" ? null : day(2 + n * 3) } });
      tasks++;
    }
  }
  for (const n of NOTES) await call("/notes", { method: "POST", body: { title: DEMO_PREFIX + n.title, body: n.body } });
  return { projects: PROJECTS.length, tasks, notes: NOTES.length };
}
