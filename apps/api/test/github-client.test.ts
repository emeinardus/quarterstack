import { describe, expect, it } from "vitest";
import { DomainError, GitHubRepoGone, GitHubTokenRejected } from "@quarterstack/core";
import { FetchGitHubClient } from "../src/github/client";

const apiRepo = (n: number) => ({ id: n, full_name: `o/r${n}`, name: `r${n}`, private: n % 2 === 0, archived: false, default_branch: "trunk", description: null, owner: { login: "o", type: "Organization" } });
const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });

function client(handler: (url: string, headers: Record<string, string>) => Response) {
  const urls: string[] = [];
  const http = (async (url: string, init: { headers: Record<string, string> }) => {
    urls.push(url);
    return handler(url, init.headers);
  }) as unknown as typeof fetch;
  return { c: new FetchGitHubClient({ web: "https://git.example.org", api: "https://git.example.org/api/v3" }, http), urls };
}

describe("FetchGitHubClient", () => {
  it("talks to the configured API address with the token and maps the viewer", async () => {
    const { c, urls } = client((_u, h) => {
      expect(h.authorization).toBe("Bearer tok");
      return json({ id: 7, login: "ana", name: null });
    });
    expect(await c.viewer("tok")).toEqual({ id: "7", login: "ana", name: null });
    expect(urls).toEqual(["https://git.example.org/api/v3/user"]);
  });

  it("follows pages until one is not full", async () => {
    const { c, urls } = client((u) => {
      const page = Number(new URL(u).searchParams.get("page"));
      return json(page === 1 ? Array.from({ length: 100 }, (_, i) => apiRepo(i)) : [apiRepo(1000)]);
    });
    const r = await c.listRepositories("tok");
    expect(r.items).toHaveLength(101);
    expect(r.truncated).toBe(false);
    expect(urls).toHaveLength(2);
    expect(r.items[0]).toMatchObject({ fullName: "o/r0", ownerType: "Organization", defaultBranch: "trunk", private: true });
  });

  it("stops at the page limit and says the list is cut", async () => {
    const { c, urls } = client(() => json(Array.from({ length: 100 }, (_, i) => apiRepo(i))));
    const r = await c.listRepositories("tok", 3);
    expect(r.truncated).toBe(true);
    expect(urls).toHaveLength(3);
  });

  it("returns null for a repository that is not there and escapes the path", async () => {
    const { c, urls } = client(() => new Response("{}", { status: 404 }));
    expect(await c.getRepository("tok", "o/missing")).toBeNull();
    expect(await c.getRepository("tok", "../x")).toBeNull();
    expect(urls).toEqual(["https://git.example.org/api/v3/repos/o/missing"]);
  });

  it("tells a rejected token from rate limits and outages without leaking the token", async () => {
    await expect(client(() => new Response("{}", { status: 401 })).c.viewer("secret-token")).rejects.toBeInstanceOf(GitHubTokenRejected);
    const limited = await client(() => new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0" } })).c.viewer("secret-token").catch((e) => e);
    expect(limited).toBeInstanceOf(DomainError);
    expect(limited).toMatchObject({ type: "upstream" });
    expect(limited.message).toContain("rate limit");
    const down = await client(() => { throw new Error("connect ECONNREFUSED with secret-token"); }).c.viewer("secret-token").catch((e) => e);
    expect(down).toMatchObject({ type: "upstream" });
    expect(down.message).not.toContain("secret-token");
    expect((await client(() => new Response("{}", { status: 500 })).c.viewer("t").catch((e) => e)).message).toContain("500");
  });

  const apiPull = (n: number, updated: string, extra: Record<string, unknown> = {}) => ({
    number: n, title: `PR ${n}`, state: "open", draft: false, html_url: `https://git.example.org/o/r/pull/${n}`, user: { login: "ana" },
    head: { ref: "feat", sha: "abc" }, base: { ref: "main" }, assignees: [{ login: "bo" }], labels: [{ name: "wip" }],
    created_at: "2026-12-01T10:00:00Z", updated_at: updated, closed_at: null, merged_at: null, ...extra,
  });
  const apiIssue = (n: number, updated: string, extra: Record<string, unknown> = {}) => ({
    number: n, title: `Issue ${n}`, state: "open", html_url: `https://git.example.org/o/r/issues/${n}`, user: null,
    assignees: [], labels: [{ name: "bug" }, "plain"], created_at: "2026-12-01T10:00:00Z", updated_at: updated, closed_at: null, ...extra,
  });

  it("maps pull requests, tells merged from closed and stops at items older than `since`", async () => {
    const { c, urls } = client(() => json([
      apiPull(3, "2026-12-20T10:00:00Z"),
      apiPull(2, "2026-12-19T10:00:00Z", { state: "closed", closed_at: "2026-12-19T10:00:00Z", merged_at: "2026-12-19T10:00:00Z" }),
      apiPull(1, "2026-12-01T10:00:00Z", { state: "closed" }),
    ]));
    const r = await c.listPullRequests("tok", "o/r", { since: new Date("2026-12-10T00:00:00Z") });
    expect(r.items.map((p) => [p.number, p.state])).toEqual([[3, "open"], [2, "merged"]]);
    expect(r.items[0]).toMatchObject({ author: "ana", headRef: "feat", baseRef: "main", headSha: "abc", assignees: ["bo"], labels: ["wip"], draft: false });
    expect(r.truncated).toBe(false);
    expect(urls[0]).toContain("/repos/o/r/pulls?state=all&sort=updated&direction=desc&per_page=100&page=1");
  });

  it("leaves pull requests out of the issue list and passes `since` on", async () => {
    const { c, urls } = client(() => json([apiIssue(7, "2026-12-20T10:00:00Z"), apiIssue(6, "2026-12-20T09:00:00Z", { pull_request: { url: "x" } }), apiIssue(5, "2026-12-19T10:00:00Z", { state: "closed", closed_at: "2026-12-19T10:00:00Z" })]));
    const r = await c.listIssues("tok", "o/r", { since: new Date("2026-12-10T00:00:00Z") });
    expect(r.items.map((i) => [i.number, i.state])).toEqual([[7, "open"], [5, "closed"]]);
    expect(r.items[0]).toMatchObject({ author: null, labels: ["bug", "plain"] });
    expect(urls[0]).toContain("since=2026-12-10T00%3A00%3A00.000Z");
  });

  it("says when more changed than the page limit allows", async () => {
    const { c, urls } = client(() => json(Array.from({ length: 100 }, (_, i) => apiIssue(i, "2026-12-20T10:00:00Z"))));
    const r = await c.listIssues("tok", "o/r", { maxPages: 2 });
    expect(r.truncated).toBe(true);
    expect(urls).toHaveLength(2);
  });

  it("raises RepoGone for a missing repository and refuses odd names", async () => {
    await expect(client(() => new Response("{}", { status: 404 })).c.listPullRequests("tok", "o/r")).rejects.toBeInstanceOf(GitHubRepoGone);
    await expect(client(() => new Response("{}", { status: 410 })).c.listIssues("tok", "o/r")).rejects.toBeInstanceOf(GitHubRepoGone);
    const { c, urls } = client(() => json([]));
    await expect(c.listIssues("tok", "../x")).rejects.toBeInstanceOf(GitHubRepoGone);
    await expect(c.listIssues("tok", "o/r/extra")).rejects.toBeInstanceOf(GitHubRepoGone);
    expect(urls).toEqual([]);
  });
});

describe("GitHub App mode", () => {
  it("lists the repositories of the installations, each once", async () => {
    const paths: string[] = [];
    const repo = (id: number, full_name: string) => ({ id, full_name, name: full_name.split("/")[1], owner: { login: full_name.split("/")[0], type: "User" }, private: true, archived: false, default_branch: "main", description: null });
    const http = (async (url: string) => {
      const path = new URL(url).pathname;
      paths.push(path);
      const body = path === "/user/installations" ? { installations: [{ id: 1 }, { id: 2 }] } : { repositories: path.includes("/1/") ? [repo(2, "org/b"), repo(1, "ana/a")] : [repo(2, "org/b")] };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const r = await new FetchGitHubClient(undefined, http, "app").listRepositories("ghu_x");
    expect(r.items.map((i) => i.fullName)).toEqual(["ana/a", "org/b"]);
    expect(r.truncated).toBe(false);
    expect(paths).toEqual(["/user/installations", "/user/installations/1/repositories", "/user/installations/2/repositories"]);
  });
});
