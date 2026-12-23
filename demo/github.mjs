// SPDX-License-Identifier: AGPL-3.0-only
// A stand-in for GitHub that answers what Quarterstack asks while the demo is recorded. It holds demo/story.mjs.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { commits, issues, person, pulls, repositories, skills } from "./story.mjs";

const SKILLS_REPO = `${person.login}/skills`;
const sha = (text) => createHash("sha1").update(text).digest("hex");
const at = (day, hour = 12, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + day);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString(); // may still lie ahead; the demo brings that to "just now"
};
/** Quarterstack asks for today "until now"; the story has the whole day. */
const endOfDay = (iso) => {
  const d = new Date(iso);
  if (d < Date.now() - 60_000) return iso;
  d.setHours(24, 0, 0, 0);
  return d.toISOString();
};
const web = (path) => `https://github.example.com/${path}`;

const repo = (fullName, id, extra = {}) => {
  const [owner, name] = fullName.split("/");
  return { id, full_name: fullName, name, private: true, archived: false, default_branch: "main", owner: { login: owner, type: owner === person.login ? "User" : "Organization" }, permissions: { push: true }, ...extra };
};
const all = [...repositories.map((r, i) => repo(r.name, 100 + i, { description: r.description, private: r.private ?? true })), repo(SKILLS_REPO, 200, { description: "Skills for Claude" })];

const pull = ([name, number, title, author, state, day, more = {}]) => ({
  number, title, state: state === "open" ? "open" : "closed", draft: !!more.draft, html_url: web(`${name}/pull/${number}`), user: { login: author },
  head: { ref: more.branch, sha: sha(`${name}#${number}`) }, base: { ref: "main" }, assignees: [], requested_reviewers: more.asks ? [{ login: person.login }] : [],
  labels: (more.labels ?? []).map((l) => ({ name: l })), created_at: at(day - 2, 9), updated_at: at(day, 8 + (number % 9), number % 60),
  closed_at: state === "open" ? null : at(day, 8 + (number % 9)), merged_at: state === "merged" ? at(day, 8 + (number % 9)) : null,
});
const issue = ([name, number, title, author, state, day, more = {}]) => ({
  number, title, state, html_url: web(`${name}/issues/${number}`), user: { login: author }, assignees: more.mine ? [{ login: person.login }] : [],
  labels: (more.labels ?? []).map((l) => ({ name: l })), created_at: at(day - 1, 10), updated_at: at(day, 7 + (number % 8), number % 60), closed_at: state === "closed" ? at(day, 15) : null,
});
const commit = ([name, message, day, hour]) => ({ sha: sha(name + message), html_url: web(`${name}/commit/${sha(name + message)}`), commit: { message, author: { date: at(day, hour) }, committer: { date: at(day, hour) } } });
const newest = (a, b) => (a.updated_at < b.updated_at ? 1 : -1);

function answer(method, path, query) {
  if (path === "/login/oauth/access_token") return { access_token: "demo", scope: "repo", token_type: "bearer" };
  if (path === "/user") return { id: 1, login: person.login, name: person.name };
  if (path === "/user/repos") return all;
  const m = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(path);
  const found = m && all.find((r) => r.full_name === m[1]);
  if (!found) return null;
  const [name, rest = ""] = [m[1], m[2]];
  const story = repositories.find((r) => r.name === name);
  if (rest === "") return found;
  if (rest === "/pulls") return pulls.filter((p) => p[0] === name).map(pull).sort(newest);
  if (rest === "/issues") return issues.filter((p) => p[0] === name).map(issue).sort(newest);
  if (rest === "/commits") return commits.filter((c) => c[0] === name).map(commit).filter((c) => (!query.get("since") || c.commit.author.date >= query.get("since")) && (!query.get("until") || c.commit.author.date < endOfDay(query.get("until"))));
  if (rest === "/releases" && method === "GET") {
    if (!story) return [];
    return [{ id: found.id, tag_name: story.release, name: story.release, body: "", draft: false, prerelease: false, target_commitish: "main", html_url: web(`${name}/releases/tag/${story.release}`), created_at: at(-story.releasedDaysAgo), published_at: at(-story.releasedDaysAgo) }];
  }
  if (rest.startsWith("/compare/")) {
    const rows = commits.filter((c) => c[0] === name).map(commit).reverse();
    return { total_commits: rows.length, commits: rows };
  }
  if (rest === "/releases/generate-notes") {
    const rows = pulls.filter((p) => p[0] === name && p[4] === "merged").map((p) => `* ${p[2]} by @${p[3]} in #${p[1]}`);
    return { name: "", body: `## What's Changed\n${rows.join("\n")}\n` };
  }
  if (rest === "/git/ref/heads/main") return { object: { sha: sha("head") } };
  if (rest.startsWith("/git/commits/")) return { tree: { sha: sha("tree") } };
  if (rest.startsWith("/git/trees/")) return { truncated: false, tree: Object.entries(skills).map(([p, text]) => ({ path: p, mode: "100644", type: "blob", sha: sha(text), size: Buffer.byteLength(text) })) };
  if (rest.startsWith("/git/blobs/")) {
    const text = Object.values(skills).find((t) => sha(t) === rest.slice(11));
    return text ? { content: Buffer.from(text).toString("base64"), encoding: "base64" } : null;
  }
  return null;
}

export const skillsRepo = SKILLS_REPO;

/** Starts it on a free port of this computer. */
export async function startGitHub() {
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    req.resume();
    req.on("end", () => {
      const body = answer(req.method, decodeURIComponent(url.pathname), url.searchParams);
      if (!body) console.error(`demo GitHub: no answer for ${req.method} ${req.url}`);
      res.writeHead(body ? 200 : 404, { "content-type": "application/json" });
      res.end(JSON.stringify(body ?? { message: "Not Found" }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, stop: () => server.close() };
}
