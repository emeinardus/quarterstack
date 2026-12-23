// SPDX-License-Identifier: AGPL-3.0-only
// Runs before the app and answers its requests from the recorded story. Nothing leaves the browser. What a visitor
// changes is kept for this tab (sessionStorage) and gone when the tab is closed.
(() => {
  const realFetch = window.fetch.bind(window);
  const read = (store, key) => {
    try {
      return store.getItem(key);
    } catch {
      return null;
    }
  };
  const asked = new URLSearchParams(location.search).get("lang");
  if (asked === "en" || asked === "de") {
    try {
      localStorage.setItem("qs.lang", asked);
    } catch {
      /* storage blocked: the browser's language decides */
    }
  }
  const stored = read(localStorage, "qs.lang");
  const lang = stored === "en" || stored === "de" ? stored : (navigator.language ?? "").toLowerCase().startsWith("de") ? "de" : "en";
  const t = (en, de) => (lang === "de" ? de : en);
  const KEY = `qs-demo-${lang}`;

  const pad = (n) => String(n).padStart(2, "0");
  const day = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  /** The recording is some days old: every date in it moves by as many days, and nothing lies in the future. */
  function current(text, recorded) {
    const days = Math.round((new Date(`${day(new Date())}T12:00:00`) - new Date(`${recorded}T12:00:00`)) / 86_400_000);
    const start = new Date(recorded).getTime();
    return text.replace(/\b(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?/g, (all, date, time) => {
      if (Math.abs(new Date(date).getTime() - start) > 200 * 86_400_000) return all;
      const d = new Date(time ? all : `${date}T12:00:00`);
      d.setDate(d.getDate() + days);
      return time ? d.toISOString() : day(d);
    });
  }

  let demo;
  async function load() {
    const kept = read(sessionStorage, KEY);
    if (kept) {
      demo = JSON.parse(kept);
      if (demo.day === day(new Date())) return;
    }
    const raw = await (await realFetch(`/demo-${lang}.json`)).text();
    demo = JSON.parse(current(raw, JSON.parse(raw).recorded));
    demo.day = day(new Date());
    const now = Date.now();
    walk(demo.answers, (o) => {
      for (const k of ["createdAt", "updatedAt", "mergedAt", "closedAt", "at"]) if (typeof o[k] === "string" && Date.parse(o[k]) > now) o[k] = new Date(now - 4 * 60_000).toISOString();
    });
    const a = demo.answers;
    a["/meta"].features.reviews = true;
    a["/reviews/runner"] = { kind: "docker", ready: true, detail: "", version: "2.1", pausedUntil: null, queued: 0, running: 0, mayStart: true };
    a["/digest"].scheduler = "internal";
    const c = a["/reviews/candidates"].items.find((x) => x.repositoryId === demo.review.repository && x.number === demo.review.number);
    finish(run(c, now - 50 * 60_000));
    save();
  }
  const save = () => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(demo));
    } catch {
      /* full or blocked: changes last until the next page */
    }
  };

  function walk(value, see) {
    if (Array.isArray(value)) value.forEach((v) => walk(v, see));
    else if (value && typeof value === "object") {
      see(value);
      Object.values(value).forEach((v) => walk(v, see));
    }
  }
  const id = () => `DEMO${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`.toUpperCase();
  const items = (key) => demo.answers[key].items;
  const LISTS = { tasks: "/tasks?limit=200", notes: "/notes?limit=100", inbox: "/inbox?limit=100", bookmarks: "/bookmarks?limit=100", projects: "/projects", snippets: "/snippets" };

  /** Reviews of the story: a queued run needs a few seconds until its report is there. */
  function run(c, at) {
    const skill = items("/skills").find((s) => s.name === "shop-review");
    c.lastRun = {
      id: id(), ownerId: skill.ownerId, repositoryId: c.repositoryId, repoFullName: c.repoFullName, pullNumber: c.number, pullTitle: c.title, ruleId: c.rule?.id ?? null,
      skillId: c.rule ? skill.id : null, skillName: c.rule ? skill.name : null, skillVersion: c.rule ? skill.version : null, headSha: c.headSha, baseRef: c.baseRef, status: "running", step: "reviewing", error: null, report: null,
      autoPost: false, requestChanges: true, postedEvent: null, postedUrl: null, postedComments: null, postedAt: null, createdAt: new Date(at).toISOString(), startedAt: new Date(at).toISOString(), finishedAt: null,
    };
    items("/reviews/runs").unshift(c.lastRun);
    return c.lastRun;
  }
  function finish(r) {
    const known = r.repositoryId === demo.review.repository && r.pullNumber === demo.review.number;
    r.report = known ? demo.review.report : { summary: t("Nothing stands in the way. The change does what its title says, and the tests cover it.", "Nichts steht im Weg. Die Änderung tut, was ihr Titel sagt, und die Tests decken sie ab."), findings: [] };
    r.status = "done";
    r.step = null;
    r.finishedAt = new Date(Date.parse(r.startedAt) + 90_000).toISOString();
    for (const c of items("/reviews/candidates")) if (c.lastRun?.id === r.id) c.lastRun = r;
  }

  /** What the start page counts and lists follows from the tasks. */
  function recount() {
    const names = Object.fromEntries(items("/projects").map((p) => [p.id, p.name]));
    for (const [key, d] of Object.entries(demo.answers)) {
      if (!key.startsWith("/dashboard")) continue;
      const project = new URLSearchParams(key.split("?")[1]).get("project");
      const open = items(LISTS.tasks).filter((x) => x.status !== "done" && (!project || x.projectId === project));
      const due = open.filter((x) => x.dueDate && x.dueDate <= demo.day);
      Object.assign(d.counts, { open: open.length, dueToday: due.filter((x) => x.dueDate === demo.day).length, overdue: due.filter((x) => x.dueDate < demo.day).length });
      d.tasks = due.sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1)).map((x) => ({ id: x.id, title: x.title, priority: x.priority, dueDate: x.dueDate, projectId: x.projectId, status: x.status, projectName: names[x.projectId] }));
    }
  }

  const fold = (s) => (s ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  function search(q, limit) {
    const terms = fold(q).split(/\s+/).filter(Boolean);
    const hits = [];
    const add = (kind, o, title, text) => {
      const whole = `${fold(title)} ${fold(text)}`;
      if (terms.length && terms.every((w) => whole.includes(w))) hits.push({ kind, id: o.id, title, snippet: (text ?? "").replace(/\s+/g, " ").slice(0, 120) });
    };
    items("/projects").forEach((o) => add("project", o, o.name, o.description));
    items(LISTS.tasks).forEach((o) => add("task", o, o.title, o.description));
    items(LISTS.notes).forEach((o) => add("note", o, o.title, o.body));
    items(LISTS.bookmarks).forEach((o) => add("bookmark", o, o.title, o.description));
    items("/skills").forEach((o) => add("skill", o, o.name, o.description));
    return { items: hits.slice(0, limit) };
  }

  const tagsOf = (body) => [...new Set([...body.matchAll(/(?:^|\s)#([\p{L}_][\p{L}\p{N}_/-]*)/gu)].map((m) => m[1].toLowerCase()))];
  const linksOf = (note) => {
    const all = items(LISTS.notes);
    const titles = (n) => [...n.body.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)].map((m) => m[1].trim());
    return {
      outgoing: [...new Set(titles(note))].map((title) => ({ title, noteId: all.find((n) => fold(n.title) === fold(title))?.id ?? null })),
      backlinks: all.filter((n) => n.id !== note.id && titles(n).some((x) => fold(x) === fold(note.title))).map((n) => ({ id: n.id, title: n.title })),
    };
  };

  /** Lists are recorded whole; the filters of the app are applied here. */
  function list(key, q) {
    let rows = items(key);
    const status = q.get("status")?.split(",");
    if (status) rows = rows.filter((x) => status.includes(x.status) || (status.includes("active") && x.status === undefined));
    if (q.get("area")) rows = rows.filter((x) => (q.get("area") === "none" ? !x.areaId : x.areaId === q.get("area")));
    if (q.get("project")) rows = rows.filter((x) => x.projectId === q.get("project"));
    if (q.get("tag")) rows = rows.filter((x) => x.tags?.includes(q.get("tag")));
    if (q.get("daily") === "exclude") rows = rows.filter((x) => !x.dailyDate);
    if (q.get("daily") === "only") rows = rows.filter((x) => x.dailyDate);
    if (q.get("state")) rows = rows.filter((x) => q.get("state").split(",").includes(x.state));
    if (key === LISTS.inbox && !q.get("handled")) rows = rows.filter((x) => !x.handledAt);
    if (q.get("unread") === "true") rows = rows.filter((x) => !x.readAt);
    return { ...demo.answers[key], items: rows.slice(0, Number(q.get("limit") ?? 200)), ...(key === LISTS.inbox && { open: items(key).filter((x) => !x.handledAt).length }) };
  }

  const NOT_HERE = Symbol("not in the demo");

  function get(path, q) {
    const a = demo.answers;
    const m = /^\/([a-z]+)(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(path);
    if (path === "/search") return search(q.get("q") ?? "", Number(q.get("limit") ?? 20));
    if (path === "/notes/by-title") return items(LISTS.notes).find((n) => fold(n.title) === fold(q.get("title"))) ?? null;
    if (path === "/notes/tags") {
      const count = {};
      items(LISTS.notes).forEach((n) => n.tags.forEach((x) => (count[x] = (count[x] ?? 0) + 1)));
      return { items: Object.entries(count).sort().map(([tag, n]) => ({ tag, count: n })) };
    }
    if (/^\/notes\/daily\//.test(path)) {
      const date = path.slice(13);
      return items(LISTS.notes).find((n) => n.dailyDate === date) ?? create("notes", { title: date, body: "", dailyDate: date });
    }
    if (m?.[1] === "notes" && m[2]) {
      const note = items(LISTS.notes).find((n) => n.id === m[2]);
      return !note ? null : m[3] === "links" ? linksOf(note) : note;
    }
    if (path === "/reports/standup/days") {
      const whole = a["/reports/standup/days?days=31&refresh=true"];
      const before = q.get("before");
      return { ...whole, days: whole.days.filter((d) => !before || d.date < before).slice(0, Number(q.get("days") ?? 3)) };
    }
    if (path === "/reviews/candidates") for (const c of items(path)) if (c.lastRun?.status === "running" && Date.now() - Date.parse(c.lastRun.startedAt) > 5000) finish(c.lastRun);
    if (path.endsWith("/file")) return a[`${path}?path=${encodeURIComponent(q.get("path"))}`] ?? null;
    if (path === "/dashboard") {
      const wanted = [q.get("project") && `project=${q.get("project")}`, q.get("source") && `source=${q.get("source")}`].filter(Boolean).join("&");
      return a[wanted ? `/dashboard?${wanted}` : "/dashboard"] ?? a["/dashboard"];
    }
    const key = LISTS[path.slice(1)] ?? path;
    const found = a[key];
    if (found === undefined) return NOT_HERE;
    return Array.isArray(found?.items) ? list(key, q) : found;
  }

  function create(kind, body) {
    const now = new Date().toISOString();
    const { ownerId } = items(LISTS.tasks)[0] ?? items("/projects")[0];
    const base = { id: id(), ownerId, createdAt: now, updatedAt: now };
    const made = {
      tasks: () => ({ ...base, projectId: null, description: null, status: "open", priority: "medium", dueDate: null, githubIssueId: null, ...body }),
      notes: () => ({ ...base, projectId: null, body: "", dailyDate: null, ...body, tags: tagsOf(body.body ?? "") }),
      inbox: () => ({ ...base, kind: /^https?:\/\/\S+$/.test(body.text) ? "link" : "thought", url: null, handledAt: null, handledAs: null, targetId: null, ...body }),
      bookmarks: () => ({ ...base, fetchedAt: null, fetchError: null, ...body, title: body.title || body.url, description: body.description ?? null }),
      projects: () => ({ ...base, areaId: null, description: null, status: "active", startDate: null, targetDate: null, ...body }),
      snippets: () => ({ ...base, projectId: null, ...body }),
    }[kind]();
    items(LISTS[kind]).unshift(made);
    return made;
  }

  function change(method, path, body) {
    const m = /^\/([a-z]+)(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(path);
    if (method === "PATCH" && path === "/me") {
      Object.assign(demo.answers["/me"], body);
      if (body.language) {
        // The other language has a story of its own; the app reloads after this.
        return demo.answers["/me"];
      }
      if (body.name) demo.answers["/auth/status"].user.name = body.name;
      return demo.answers["/me"];
    }
    if (method === "PUT" && path === "/focus") return (demo.answers["/focus"] = { until: body.minutes ? new Date(Date.now() + body.minutes * 60_000).toISOString() : null, held: 0 });
    if (method === "PUT" && path === "/digest") return Object.assign(demo.answers["/digest"], body);
    if (method === "POST" && path === "/notifications/read") {
      items("/notifications").forEach((n) => (n.readAt ??= new Date().toISOString()));
      demo.answers["/notifications"].unread = 0;
      return null;
    }
    if (method === "POST" && path === "/areas") {
      const area = { ...demo.answers["/areas"][0], id: id(), name: body.name, slug: fold(body.name).replace(/[^a-z0-9]+/g, "-") };
      demo.answers["/areas"].push(area);
      return area;
    }
    if (method === "POST" && path === "/reviews/runs") return run(items("/reviews/candidates").find((c) => c.repositoryId === body.repositoryId && c.number === body.number), Date.now());
    if (method === "POST" && /^\/releases\/repos\/[^/]+\/notes$/.test(path)) return demo.answers[`POST ${path}`] ?? NOT_HERE;
    if (m && LISTS[m[1]]) {
      const [, kind, one, action] = m;
      const rows = items(LISTS[kind]);
      if (method === "POST" && !one) return create(kind, body);
      const row = rows.find((x) => x.id === one);
      if (!row) return NOT_HERE;
      if (kind === "inbox" && method === "POST") {
        const first = row.text.split("\n")[0].slice(0, 200);
        const made = action === "note" ? create("notes", { title: body?.title ?? first, body: row.text, projectId: body?.projectId ?? null }) : action === "task" ? create("tasks", { title: body.title ?? first, projectId: body.projectId }) : action === "bookmark" ? create("bookmarks", { url: row.url ?? row.text }) : null;
        Object.assign(row, { handledAt: new Date().toISOString(), handledAs: action === "archive" ? "archived" : action, targetId: made?.id ?? null });
        return made ?? row;
      }
      if (method === "PATCH" && !action) {
        Object.assign(row, body, { updatedAt: new Date().toISOString() });
        if (kind === "notes") row.tags = tagsOf(row.body);
        return row;
      }
      if (method === "DELETE") {
        rows.splice(rows.indexOf(row), 1);
        return null;
      }
    }
    return NOT_HERE;
  }

  const reply = (status, body) => new Response(body === null ? null : JSON.stringify(body), { status: body === null && status === 200 ? 204 : status, headers: { "content-type": "application/json" } });
  const loaded = load();

  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, location.origin);
    if (url.origin !== location.origin || (url.pathname !== "/config.json" && !url.pathname.startsWith("/api/v1/"))) return realFetch(input, init);
    await loaded;
    if (url.pathname === "/config.json") return reply(200, { apiUrl: "/api" });
    const path = decodeURIComponent(url.pathname.slice(7));
    const method = (init.method ?? "GET").toUpperCase();
    // A copy: the app must not see later changes in what it was given.
    const answer = method === "GET" ? get(path, url.searchParams) : change(method, path, typeof init.body === "string" ? JSON.parse(init.body) : null);
    if (answer === NOT_HERE) return reply(409, { title: "Demo", detail: t("This part is not in the demo. In your own Quarterstack it works.", "Dieser Teil ist in der Demo nicht dabei. In deinem eigenen Quarterstack funktioniert er.") });
    if (answer === null && method === "GET") return reply(404, { title: "Not found", detail: t("Not found", "Nicht gefunden") });
    if (method !== "GET") recount();
    save();
    return reply(200, answer);
  };

  // The app's service worker is not part of the demo.
  if (navigator.serviceWorker) navigator.serviceWorker.register = () => Promise.reject(new Error("not in the demo"));

  // Links to the invented GitHub and downloads lead nowhere.
  let bar;
  const say = (text) => {
    bar.firstChild.textContent = text;
    clearTimeout(say.timer);
    say.timer = setTimeout(() => (bar.firstChild.textContent = HELLO), 4000);
  };
  const HELLO = t("Demo with invented data. Changes stay in this tab.", "Demo mit erfundenen Daten. Änderungen bleiben in diesem Tab.");
  document.addEventListener("click", (e) => {
    const href = e.target.closest?.("a[href]")?.getAttribute("href") ?? "";
    if (!/^https:\/\/github\.example\.com|^\/api\//.test(href)) return;
    e.preventDefault();
    e.stopPropagation();
    say(t("In the demo this link leads nowhere.", "In der Demo führt dieser Link nirgendwohin."));
  }, true);
  document.addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = ".demo-bar{display:flex;gap:4px 14px;flex-wrap:wrap;justify-content:center;padding:7px 14px;font:14px/1.4 Outfit,system-ui,sans-serif;background:#9fc7b8;color:#10201a}.demo-bar button{all:unset;cursor:pointer;text-decoration:underline}.demo-bar a{color:inherit}.demo-bar button:focus-visible{outline:2px solid #10201a;outline-offset:2px}";
    bar = document.createElement("div");
    bar.className = "demo-bar";
    bar.setAttribute("role", "status");
    const text = document.createElement("span");
    text.textContent = HELLO;
    const again = document.createElement("button");
    again.type = "button";
    again.textContent = t("Start over", "Von vorn beginnen");
    again.addEventListener("click", () => {
      sessionStorage.removeItem(KEY);
      location.href = "/";
    });
    // The website the demo belongs to; it names who is responsible.
    const imprint = document.createElement("a");
    imprint.href = t("https://quarterstack.de/imprint/", "https://quarterstack.de/de/impressum/");
    imprint.textContent = t("Imprint", "Impressum");
    bar.append(text, again, imprint);
    document.body.prepend(style, bar);
  });
})();
