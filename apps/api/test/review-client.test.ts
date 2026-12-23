import { describe, expect, it } from "vitest";
import { GitHubRepoGone, GitHubReviewRefused, GitHubReviewRejected, GitHubTokenRejected, DomainError } from "@quarterstack/core";
import { FetchReviewClient } from "../src/github/review-client";

const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });
interface Seen {
  method: string;
  url: string;
  body: unknown;
  headers: Record<string, string>;
}
function client(handler: (s: Seen) => Response) {
  const seen: Seen[] = [];
  const http = (async (url: string, init: { method: string; body?: string; headers: Record<string, string>; redirect?: string }) => {
    const s = { method: init.method, url: url.replace("https://git.example.org/api/v3", ""), body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers };
    expect(init.redirect).toBe("error");
    seen.push(s);
    return handler(s);
  }) as unknown as typeof fetch;
  return { c: new FetchReviewClient({ web: "https://git.example.org", api: "https://git.example.org/api/v3" }, http), seen };
}
const apiPull = { number: 7, title: "T", user: { login: "bo" }, state: "open", draft: false, head: { ref: "f", sha: "a".repeat(40) }, base: { ref: "main" }, html_url: "https://x/pull/7", assignees: [], labels: [], created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-02T00:00:00Z", closed_at: null, merged_at: null };

describe("FetchReviewClient", () => {
  it("reads a pull request at its current commit, or null when it does not exist", async () => {
    const { c, seen } = client((s) => (s.url.endsWith("/pulls/99") ? json({}, { status: 404 }) : json(apiPull)));
    expect(await c.getPull("tok", "o/r", 7)).toMatchObject({ number: 7, headSha: "a".repeat(40), baseRef: "main", state: "open" });
    expect(seen[0]).toMatchObject({ method: "GET", url: "/repos/o/r/pulls/7" });
    expect(seen[0]!.headers.authorization).toBe("Bearer tok");
    expect(await c.getPull("tok", "o/r", 99)).toBeNull();
    expect(await c.getPull("tok", "o/r", -1)).toBeNull();
  });

  it("reads the diff between the base branch and the commit, as diff text", async () => {
    const sha = "c".repeat(40);
    const { c, seen } = client(() => new Response("diff --git a/x b/x\n+hi\n", { status: 200 }));
    expect(await c.getDiff("t", "o/r", "release/1.0", sha, 1000)).toEqual({ diff: "diff --git a/x b/x\n+hi\n", truncated: false });
    expect(seen[0]!.url).toBe(`/repos/o/r/compare/release%2F1.0...${sha}`);
    expect(seen[0]!.headers.accept).toBe("application/vnd.github.diff");
  });

  it("stops reading a diff that is too long", async () => {
    const { c } = client(() => new Response("x".repeat(5000), { status: 200 }));
    expect(await c.getDiff("t", "o/r", "main", "a".repeat(40), 1000)).toEqual({ diff: "", truncated: true });
  });

  it("posts one review with the commit, the event and the comments", async () => {
    const { c, seen } = client(() => json({ html_url: "https://x/pull/7#pullrequestreview-5" }, { status: 200 }));
    const r = await c.createReview("t", "o/r", 7, { commitId: "a".repeat(40), event: "COMMENT", body: "Hi", comments: [{ path: "a.ts", line: 2, side: "RIGHT", body: "c" }] });
    expect(r).toEqual({ url: "https://x/pull/7#pullrequestreview-5" });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: "POST", url: "/repos/o/r/pulls/7/reviews", body: { commit_id: "a".repeat(40), event: "COMMENT", body: "Hi", comments: [{ path: "a.ts", line: 2, side: "RIGHT", body: "c" }] } });
  });

  it("only ever uses the one allowed write request", async () => {
    const { c, seen } = client((s) => (s.url.includes("/compare/") ? new Response("diff", { status: 200 }) : json(s.method === "GET" ? apiPull : { html_url: "https://x" })));
    await c.getPull("t", "o/r", 7);
    await c.getDiff("t", "o/r", "main", "a".repeat(40), 100);
    await c.createReview("t", "o/r", 7, { commitId: "a".repeat(40), event: "REQUEST_CHANGES", body: "b", comments: [] });
    const writes = seen.filter((s) => s.method !== "GET");
    expect(writes.map((w) => `${w.method} ${w.url}`)).toEqual(["POST /repos/o/r/pulls/7/reviews"]);
    expect(["COMMENT", "REQUEST_CHANGES"]).toContain((writes[0]!.body as { event: string }).event);
  });

  it("translates answers of GitHub into errors that are safe to show", async () => {
    const answer = (status: number, headers: Record<string, string> = {}) => client(() => json({ message: "secret detail" }, { status, headers })).c;
    await expect(answer(401).getPull("t", "o/r", 7)).rejects.toBeInstanceOf(GitHubTokenRejected);
    await expect(answer(404).getDiff("t", "o/r", "m", "a".repeat(40), 10)).rejects.toBeInstanceOf(GitHubRepoGone);
    const post = (c: FetchReviewClient) => c.createReview("t", "o/r", 7, { commitId: "a", event: "COMMENT", body: "b", comments: [] });
    await expect(post(answer(404))).rejects.toBeInstanceOf(GitHubReviewRefused);
    await expect(post(answer(403))).rejects.toBeInstanceOf(GitHubReviewRefused);
    await expect(post(answer(422))).rejects.toBeInstanceOf(GitHubReviewRejected);
    const limited = await post(answer(403, { "x-ratelimit-remaining": "0" })).catch((e) => e);
    expect(limited).toBeInstanceOf(DomainError);
    expect(limited.message).toContain("rate limit");
    const err = await post(answer(500)).catch((e) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect(JSON.stringify(err.message)).not.toContain("secret detail");
    const down = new FetchReviewClient(undefined, (async () => {
      throw new Error("ECONNRESET token=tok");
    }) as unknown as typeof fetch);
    const e = await down.getPull("tok", "o/r", 7).catch((x) => x);
    expect(e).toBeInstanceOf(DomainError);
    expect(e.message).not.toContain("tok");
  });

  it("refuses odd repository names", async () => {
    const { c } = client(() => json(apiPull));
    await expect(c.getPull("t", "../etc", 7)).rejects.toBeInstanceOf(GitHubRepoGone);
    await expect(c.getPull("t", "a/b/c", 7)).rejects.toBeInstanceOf(GitHubRepoGone);
  });
});
