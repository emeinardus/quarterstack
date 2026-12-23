// SPDX-License-Identifier: AGPL-3.0-only
// Runs a real instance, fills it with the story and keeps its answers for the demo.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { skillsRepo, startGitHub } from "./github.mjs";
import * as story from "./story.mjs";

process.env.TZ ??= "Europe/Berlin"; // the instance and the story share their days
const root = fileURLToPath(new URL("..", import.meta.url));
const require = createRequire(import.meta.url);
const { generateInstanceSecrets } = require("../packages/config/dist/index.js");
const { firstAccountCode } = require("../packages/core/dist/index.js");
const WEB = "https://deck.example.org";

const freePort = () => new Promise((r) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address();
    s.close(() => r(port));
  });
});
const isoDay = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export async function record(lang) {
  const pick = (v) => (Array.isArray(v) ? v[lang === "en" ? 0 : 1] : v);
  const dir = mkdtempSync(join(tmpdir(), "qs-demo-"));
  const github = await startGitHub();
  const port = await freePort();
  const secrets = generateInstanceSecrets();
  const env = {
    PATH: process.env.PATH, HOME: dir, TZ: process.env.TZ, NODE_ENV: "production", PORT: String(port), LOG_LEVEL: "error", QS_ENV_FILE: join(dir, "none.env"),
    QS_PUBLIC_URL: WEB, DATABASE_URL: `sqlite://${join(dir, "demo.db")}`, ...secrets,
    GITHUB_CLIENT_ID: "demo", GITHUB_CLIENT_SECRET: "demo-demo-demo", GITHUB_URL: github.url, GITHUB_API_URL: github.url, SCHEDULER: "off", NOTIFICATION_LANGUAGE: lang,
  };
  const server = spawn(process.execPath, [join(root, "apps/api/dist/main.js")], { env, cwd: dir, stdio: ["ignore", "inherit", "inherit"] });
  const base = `http://127.0.0.1:${port}`;
  const cookies = new Map();
  let csrf = "";

  const call = async (method, path, body, quiet = false) => {
    const res = await fetch(`${base}${path.startsWith("/api") ? path : `/api/v1${path}`}`, {
      method, redirect: "manual",
      headers: { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "), ...(csrf && { "x-csrf-token": csrf }), ...(body && { "content-type": "application/json" }) },
      body: body && JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
      cookies.set(name, value);
    }
    const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
    if (res.status >= 400 && !quiet) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(data)}`);
    return { status: res.status, data, location: res.headers.get("location") };
  };
  const post = async (path, body) => (await call("POST", path, body)).data;

  try {
    for (let i = 0; ; i++) {
      try {
        if ((await fetch(`${base}/healthz`)).ok) break;
      } catch {
        if (i > 100) throw new Error("the instance did not start");
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    // Fill it.
    const { person } = story;
    const signedUp = await post("/auth/register", { email: person.email, name: person.name, password: secrets.SESSION_SECRET.slice(0, 40), setupCode: firstAccountCode(secrets.SESSION_SECRET), timezone: env.TZ });
    csrf = signedUp.csrfToken;
    await call("PATCH", "/me", { language: lang, timezone: env.TZ });
    const areas = {};
    for (const a of story.areas) areas[a.key] = (await post("/areas", { name: pick(a.name) })).id;
    const projects = {};
    for (const p of story.projects) {
      projects[p.key] = (await post("/projects", { name: pick(p.name), areaId: areas[p.area], status: p.status, description: pick(p.description), ...(p.target && { targetDate: isoDay(p.target) }) })).id;
    }
    const go = await call("GET", `/github/connect?redirect=${encodeURIComponent(`${WEB}/github`)}`);
    await call("GET", `/auth/github/callback?code=demo&state=${new URL(go.location).searchParams.get("state")}`);
    const connection = (await call("GET", "/github")).data.connections[0].id;
    const tracked = (await post("/github/repositories", { connectionId: connection, fullNames: story.repositories.map((r) => r.name) })).items;
    for (const r of story.repositories) {
      const { id } = tracked.find((t) => t.fullName === r.name);
      await call("PATCH", `/github/repositories/${id}`, { projectId: projects[r.project] });
      await post(`/github/repositories/${id}/sync`);
    }
    await post("/skills/storage", { connectionId: connection, fullName: skillsRepo });
    for (const [project, title, status, priority, due, description] of story.tasks) {
      await post("/tasks", { projectId: projects[project], title: pick(title), status, priority, dueDate: due === null ? null : isoDay(due), ...(description && { description: pick(description) }) });
    }
    for (const n of story.notes) await post("/notes", { title: pick(n.title), body: pick(n.body), projectId: projects[n.project] });
    const daily = (await call("GET", `/notes/daily/${isoDay(0)}`)).data;
    await call("PATCH", `/notes/${daily.id}`, { body: pick(story.today) });
    for (const text of story.inbox) await post("/inbox", { text: pick(text) });
    for (const b of story.bookmarks) await post("/bookmarks", { url: b.url, title: b.title, description: pick(b.description) });
    for (const s of story.snippets) await post("/snippets", { title: pick(s.title), command: s.command, projectId: projects[s.project] });
    for (const c of story.cloud) {
      const metrics = c.metrics.map(([key, en, de, unit, value, limit]) => [key, lang === "en" ? en : de, unit, value, limit].join(" | ")).join("\n");
      await post("/cloud/accounts", { provider: "manual", name: pick(c.name), areaId: areas[c.area], credentials: { metrics } });
    }
    const skills = (await call("GET", "/skills")).data.items;
    await call("PUT", `/skills/${skills.find((s) => s.name === "shop-review").id}/projects`, { projectIds: [projects.store] });
    await post("/reviews/rules", { name: pick(story.reviewRule.name), repoPattern: story.reviewRule.repoPattern, basePattern: story.reviewRule.basePattern, skillId: skills.find((s) => s.name === "shop-review").id, active: true, autoPost: false, requestChanges: true });

    // Written down over the last days, not all within this second.
    const Database = createRequire(join(root, "packages/db/package.json"))("better-sqlite3");
    const db = new Database(join(dir, "demo.db"));
    const age = (table, id, created, updated) => {
      const time = ([day, hour]) => {
        const d = new Date();
        d.setDate(d.getDate() + day);
        d.setHours(hour, (id.charCodeAt(id.length - 1) * 7) % 60, 0, 0);
        return d.toISOString();
      };
      db.prepare(`update ${table} set created_at = ?, updated_at = ? where id = ?`).run(time(created), time(updated), id);
    };
    const saved = (await call("GET", "/tasks?limit=200")).data.items;
    story.tasks.forEach(([, title, status, , due], i) => {
      const { id } = saved.find((x) => x.title === pick(title));
      age("tasks", id, [-8 + (i % 4), 9 + (i % 7)], status === "done" ? [due, 16] : status === "in_progress" ? [0, 8] : [-8 + (i % 4), 9 + (i % 7)]);
    });
    const written = (await call("GET", "/notes?limit=100")).data.items;
    story.notes.forEach((n, i) => age("notes", written.find((x) => x.title === pick(n.title)).id, [-9 + i, 10], [-1 - i * 2, 13 + i]));
    age("notes", daily.id, [0, 8], [0, 8]);
    db.close();

    // Keep the answers.
    const answers = {};
    const keep = async (path) => {
      const r = await call("GET", path, undefined, true);
      if (r.status !== 200) throw new Error(`GET ${path}: ${r.status}`);
      return (answers[path] = r.data);
    };
    answers["/config.json"] = { apiUrl: "/api" };
    for (const p of ["/meta", "/auth/status", "/me", "/me/sessions", "/areas", "/focus", "/github", "/github/repositories", "/github/pull-requests", "/github/issues", "/projects", "/tasks?limit=200", "/notes?limit=100", "/notes/tags", "/inbox?limit=100", "/bookmarks?limit=100", "/snippets", "/skills", "/skills/storage", "/cloud/accounts", "/cloud/providers", "/notifications", "/notifications/preferences", "/notifications/deliveries", "/notifications/push", "/digest", "/digest/preview", "/reviews/candidates", "/reviews/rules", "/reviews/runner", "/reviews/runs", "/settings", "/tokens", "/dashboard", "/reports/standup/days?days=31&refresh=true"]) await keep(p);
    await keep(`/github/connections/${connection}/available`);
    for (const n of [...answers["/notes?limit=100"].items]) {
      await keep(`/notes/${n.id}`);
      await keep(`/notes/${n.id}/links`);
    }
    for (const r of tracked) await keep(`/releases/repos/${r.id}`);
    for (const r of tracked) answers[`POST /releases/repos/${r.id}/notes`] = await post(`/releases/repos/${r.id}/notes`, { tagName: answers[`/releases/repos/${r.id}`].suggestion?.tagName ?? "v1.0.0" });
    for (const s of skills) {
      const detail = await keep(`/skills/${s.id}`);
      await keep(`/skills/${s.id}/versions`);
      for (const f of detail.files ?? []) await keep(`/skills/${s.id}/file?path=${encodeURIComponent(f.path)}`);
    }
    for (const id of Object.values(projects)) for (const source of ["", "github", "task", "note"]) await keep(`/dashboard?project=${id}${source && `&source=${source}`}`);
    for (const source of ["github", "task", "note"]) await keep(`/dashboard?source=${source}`);

    const text = JSON.stringify({ lang, recorded: isoDay(0), review: { repository: tracked.find((t) => t.fullName === story.review.repository).id, number: story.review.number, report: pick(story.review.report) }, answers });
    return JSON.parse(text.replaceAll(github.url, "https://github.example.com").replaceAll(base, WEB).replaceAll(dir, "/data"));
  } finally {
    server.kill();
    github.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(await record(process.argv[2] ?? "en"), null, 1));
