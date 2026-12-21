import { describe, expect, it } from "vitest";
import { DomainError, GitHubTokenRejected } from "@quarterdeck/core";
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
});
