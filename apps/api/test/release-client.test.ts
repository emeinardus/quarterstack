import { describe, expect, it } from "vitest";
import { DomainError, GitHubRepoGone, GitHubTagTaken, GitHubTokenRejected, GitHubWriteRefused } from "@quarterstack/core";
import { FetchReleaseClient } from "../src/github/release-client";

const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });
const api = (id: number, tag: string, extra: object = {}) => ({ id, tag_name: tag, name: null, body: null, draft: false, prerelease: false, target_commitish: "main", html_url: `https://git.example.org/o/r/releases/tag/${tag}`, created_at: "2026-01-02T00:00:00Z", published_at: "2026-01-03T00:00:00Z", ...extra });

interface Seen {
  method: string;
  url: string;
  body: unknown;
  headers: Record<string, string>;
}

function client(handler: (s: Seen) => Response) {
  const seen: Seen[] = [];
  const http = (async (url: string, init: { method: string; body?: string; headers: Record<string, string> }) => {
    const s = { method: init.method, url: url.replace("https://git.example.org/api/v3", ""), body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers };
    seen.push(s);
    return handler(s);
  }) as unknown as typeof fetch;
  return { c: new FetchReleaseClient({ web: "https://git.example.org", api: "https://git.example.org/api/v3" }, http), seen };
}

describe("FetchReleaseClient", () => {
  it("reads releases and maps them", async () => {
    const { c, seen } = client(() => json([api(5, "v1.0.0", { name: "One", body: "Notes" }), api(4, "v0.9.0", { draft: true, published_at: null })]));
    const list = await c.listReleases("tok", "o/r", 30);
    expect(seen[0]).toMatchObject({ method: "GET", url: "/repos/o/r/releases?per_page=30" });
    expect(seen[0]!.headers.authorization).toBe("Bearer tok");
    expect(list[0]).toMatchObject({ id: "5", tagName: "v1.0.0", name: "One", body: "Notes", draft: false, publishedAt: new Date("2026-01-03T00:00:00Z") });
    expect(list[1]).toMatchObject({ id: "4", draft: true, publishedAt: null, name: null, body: "" });
  });

  it("lists commits since a tag newest first, or the latest commits without one, and treats a missing tag as null", async () => {
    const { c, seen } = client((s) =>
      s.url.includes("/compare/") ? (s.url.includes("gone") ? json({ message: "Not Found" }, { status: 404 }) : json({ total_commits: 2, commits: [{ sha: "a1", commit: { message: "old" } }, { sha: "b2", commit: { message: "new" } }] })) : json([{ sha: "c3", commit: { message: "latest" } }]),
    );
    const since = await c.commitsSince("t", "o/r", "v1.0.0", "main", 100);
    expect(seen[0]!.url).toBe("/repos/o/r/compare/v1.0.0...main?per_page=100");
    expect(since).toEqual({ commits: [{ sha: "b2", message: "new" }, { sha: "a1", message: "old" }], total: 2 });
    expect(await c.commitsSince("t", "o/r", "gone", "main", 100)).toBeNull();
    expect(await c.commitsSince("t", "o/r", null, "main", 50)).toEqual({ commits: [{ sha: "c3", message: "latest" }], total: 1 });
    expect(seen[2]!.url).toBe("/repos/o/r/commits?sha=main&per_page=50");
  });

  it("reads the newest commits of a long comparison, which GitHub puts on its last pages", async () => {
    for (const total of [101, 150, 200, 250]) {
      const all = Array.from({ length: total }, (_, i) => ({ sha: `s${i + 1}`, commit: { message: `c${i + 1}` } }));
      const { c, seen } = client((s) => {
        const page = Number(new URL(s.url, "http://x").searchParams.get("page") ?? 1);
        return json({ total_commits: total, commits: all.slice((page - 1) * 100, page * 100) });
      });
      const since = (await c.commitsSince("t", "o/r", "v1.0.0", "main", 100))!;
      expect(since.total).toBe(total);
      expect(since.commits.map((x) => x.sha)).toEqual(all.slice(-100).map((x) => x.sha).reverse());
      expect(seen.length).toBeLessThanOrEqual(3);
    }
  });

  it("checks tags and branches, with slashes in the path", async () => {
    const { c, seen } = client((s) => (s.url.endsWith("/missing") ? json({}, { status: 404 }) : json({})));
    expect(await c.tagExists("t", "o/r", "release/1.0")).toBe(true);
    expect(await c.tagExists("t", "o/r", "missing")).toBe(false);
    expect(await c.branchExists("t", "o/r", "feature/x y")).toBe(true);
    expect(seen.map((s) => s.url)).toEqual(["/repos/o/r/git/ref/tags/release/1.0", "/repos/o/r/git/ref/tags/missing", "/repos/o/r/branches/feature/x%20y"]);
  });

  it("creates a release, publishes a draft and asks for notes, and sends nothing else that changes anything", async () => {
    const { c, seen } = client((s) => (s.url.endsWith("generate-notes") ? json({ name: "v2", body: "## Changes" }) : json(api(9, "v2.0.0", { draft: true }))));
    const created = await c.createRelease("t", "o/r", { tagName: "v2.0.0", targetCommitish: "main", name: "Two", body: "B", draft: true, prerelease: false, makeLatest: true });
    expect(created).toMatchObject({ id: "9", tagName: "v2.0.0" });
    await c.publishRelease("t", "o/r", "9", false);
    expect(await c.generateNotes("t", "o/r", { tagName: "v2.0.0", targetCommitish: "main", previousTagName: "v1.0.0" })).toEqual({ name: "v2", body: "## Changes" });
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual(["POST /repos/o/r/releases", "PATCH /repos/o/r/releases/9", "POST /repos/o/r/releases/generate-notes"]);
    expect(seen[0]!.body).toEqual({ tag_name: "v2.0.0", target_commitish: "main", name: "Two", body: "B", draft: true, prerelease: false, make_latest: "true" });
    expect(seen[1]!.body).toEqual({ draft: false, make_latest: "false" });
    expect(seen[2]!.body).toEqual({ tag_name: "v2.0.0", target_commitish: "main", previous_tag_name: "v1.0.0" });
  });

  it("only ever uses the allowed write requests", async () => {
    const { c, seen } = client(() => json([]));
    await c.listReleases("t", "o/r", 10).catch(() => undefined);
    await c.commitsSince("t", "o/r", null, "main", 10).catch(() => undefined);
    await c.tagExists("t", "o/r", "x").catch(() => undefined);
    await c.branchExists("t", "o/r", "x").catch(() => undefined);
    expect(seen.every((s) => s.method === "GET")).toBe(true);
  });

  it("translates failures without leaking the token", async () => {
    const make = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => client(() => json(body, { status, headers })).c;
    await expect(make(401).listReleases("secret-token", "o/r", 10)).rejects.toBeInstanceOf(GitHubTokenRejected);
    await expect(make(404).listReleases("secret-token", "o/r", 10)).rejects.toBeInstanceOf(GitHubRepoGone);
    const input = { tagName: "v1", targetCommitish: "main", name: "v1", body: "", draft: true, prerelease: false, makeLatest: true };
    await expect(make(404).createRelease("t", "o/r", input)).rejects.toBeInstanceOf(GitHubWriteRefused);
    await expect(make(403).createRelease("t", "o/r", input)).rejects.toBeInstanceOf(GitHubWriteRefused);
    await expect(make(422, { message: "Validation Failed", errors: [{ code: "already_exists", field: "tag_name" }] }).createRelease("t", "o/r", input)).rejects.toBeInstanceOf(GitHubTagTaken);
    const bad = await make(422, { message: "Validation\nFailed", errors: [{ code: "invalid" }] }).createRelease("t", "o/r", input).catch((e) => e);
    expect(bad).toBeInstanceOf(DomainError);
    expect(bad.message).toBe("GitHub did not accept the request: Validation Failed");
    const limited = await make(403, {}, { "x-ratelimit-remaining": "0" }).listReleases("t", "o/r", 10).catch((e) => e);
    expect(limited.message).toContain("rate limit");
    const down = await new FetchReleaseClient({ web: "https://x", api: "https://x/api" }, (async () => { throw new Error("secret-token in message"); }) as unknown as typeof fetch).listReleases("secret-token", "o/r", 10).catch((e) => e);
    expect(down.message).toBe("GitHub could not be reached");
  });

  it("refuses names that would change the request path", async () => {
    const { c, seen } = client(() => json([]));
    await expect(c.listReleases("t", "../etc", 10)).rejects.toBeInstanceOf(GitHubRepoGone);
    await expect(c.listReleases("t", "o/r/extra", 10)).rejects.toBeInstanceOf(GitHubRepoGone);
    await expect(c.publishRelease("t", "o/r", "9/../../x", true)).rejects.toBeInstanceOf(GitHubRepoGone);
    expect(seen).toEqual([]);
  });
});
