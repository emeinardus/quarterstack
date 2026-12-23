// SPDX-License-Identifier: AGPL-3.0-only
import {
  GitHubRepoGone,
  GitHubTagTaken,
  GitHubTokenRejected,
  GitHubWriteRefused,
  upstream,
  type NewRelease,
  type ReleaseClient,
  type RemoteCommit,
  type RemoteRelease,
} from "@quarterstack/core";
import { GITHUB_COM, type GitHubUrls } from "./urls";

type Fetch = typeof fetch;

interface ApiRelease {
  id: number;
  tag_name: string;
  name: string | null;
  body: string | null;
  draft: boolean;
  prerelease: boolean;
  target_commitish: string;
  html_url: string;
  created_at: string;
  published_at: string | null;
}

interface ApiCommit {
  sha: string;
  commit: { message: string };
}

const seg = (path: string) => path.split("/").map(encodeURIComponent).join("/");

function repoPath(fullName: string): string {
  const [owner, name, ...rest] = fullName.split("/");
  if (!owner || !name || rest.length || /^\.{1,2}$/.test(owner) || /^\.{1,2}$/.test(name)) throw new GitHubRepoGone("not a repository name");
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}

function toRelease(r: ApiRelease): RemoteRelease {
  return {
    id: String(r.id),
    tagName: r.tag_name,
    name: r.name ?? null,
    body: r.body ?? "",
    draft: !!r.draft,
    prerelease: !!r.prerelease,
    targetCommitish: r.target_commitish,
    url: r.html_url,
    createdAt: new Date(r.created_at),
    publishedAt: r.published_at ? new Date(r.published_at) : null,
  };
}

/**
 * Releases through the GitHub REST API. The only requests that change anything are creating a release
 * (POST …/releases), publishing a draft (PATCH …/releases/{id}) and asking for generated notes (POST …/generate-notes,
 * which writes nothing). Errors never carry the token.
 */
export class FetchReleaseClient implements ReleaseClient {
  constructor(
    private readonly urls: GitHubUrls = GITHUB_COM,
    private readonly http: Fetch = fetch,
  ) {}

  async listReleases(token: string, fullName: string, limit: number): Promise<RemoteRelease[]> {
    const res = await this.send(token, "GET", `${repoPath(fullName)}/releases?per_page=${Math.min(Math.max(limit, 1), 100)}`);
    return ((await res.json()) as ApiRelease[]).map(toRelease);
  }

  async commitsSince(token: string, fullName: string, base: string | null, head: string, limit: number): Promise<{ commits: RemoteCommit[]; total: number } | null> {
    const repo = repoPath(fullName);
    const per = Math.min(Math.max(limit, 1), 100);
    if (base === null) {
      const res = await this.send(token, "GET", `${repo}/commits?sha=${encodeURIComponent(head)}&per_page=${per}`);
      const rows = (await res.json()) as ApiCommit[];
      return { commits: rows.map(toCommit), total: rows.length };
    }
    const res = await this.send(token, "GET", `${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?per_page=${per}`, undefined, { on404: "null" });
    if (res.status === 404) return null;
    const body = (await res.json()) as { total_commits?: number; ahead_by?: number; commits?: ApiCommit[] };
    // The compare endpoint lists oldest first, also across its pages: the newest commits are on the last two.
    let rows = body.commits ?? [];
    const total = body.total_commits ?? body.ahead_by ?? rows.length;
    const last = Math.ceil(total / per);
    if (last > 1) {
      const page = async (n: number) => {
        const r = await this.send(token, "GET", `${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?per_page=${per}&page=${n}`);
        return ((await r.json()) as { commits?: ApiCommit[] }).commits ?? [];
      };
      const [before, end] = await Promise.all([last === 2 ? rows : page(last - 1), page(last)]);
      rows = [...before, ...end].slice(-per);
    }
    return { commits: rows.map(toCommit).reverse(), total };
  }

  async tagExists(token: string, fullName: string, tag: string): Promise<boolean> {
    const res = await this.send(token, "GET", `${repoPath(fullName)}/git/ref/tags/${seg(tag)}`, undefined, { on404: "null" });
    return res.status !== 404;
  }

  async branchExists(token: string, fullName: string, branch: string): Promise<boolean> {
    const res = await this.send(token, "GET", `${repoPath(fullName)}/branches/${seg(branch)}`, undefined, { on404: "null" });
    return res.status !== 404;
  }

  async generateNotes(token: string, fullName: string, input: { tagName: string; targetCommitish: string; previousTagName?: string }): Promise<{ name: string; body: string }> {
    const body: Record<string, string> = { tag_name: input.tagName, target_commitish: input.targetCommitish };
    if (input.previousTagName) body.previous_tag_name = input.previousTagName;
    const res = await this.send(token, "POST", `${repoPath(fullName)}/releases/generate-notes`, body, { write: true });
    const r = (await res.json()) as { name?: string; body?: string };
    return { name: r.name ?? input.tagName, body: r.body ?? "" };
  }

  async createRelease(token: string, fullName: string, input: NewRelease): Promise<RemoteRelease> {
    const res = await this.send(
      token,
      "POST",
      `${repoPath(fullName)}/releases`,
      {
        tag_name: input.tagName,
        target_commitish: input.targetCommitish,
        name: input.name,
        body: input.body,
        draft: input.draft,
        prerelease: input.prerelease,
        make_latest: input.makeLatest ? "true" : "false",
      },
      { write: true },
    );
    return toRelease((await res.json()) as ApiRelease);
  }

  async publishRelease(token: string, fullName: string, releaseId: string, makeLatest: boolean): Promise<RemoteRelease> {
    if (!/^\d{1,20}$/.test(releaseId)) throw new GitHubRepoGone("not a release id");
    const res = await this.send(token, "PATCH", `${repoPath(fullName)}/releases/${releaseId}`, { draft: false, make_latest: makeLatest ? "true" : "false" }, { write: true });
    return toRelease((await res.json()) as ApiRelease);
  }

  private async send(token: string, method: "GET" | "POST" | "PATCH", path: string, body?: unknown, opts: { write?: boolean; on404?: "null" } = {}): Promise<Response> {
    let res: Response;
    try {
      res = await this.http(this.urls.api + path, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "quarterstack",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
      });
    } catch {
      throw upstream("GitHub could not be reached");
    }
    if (res.ok) return res;
    if (res.status === 404 && opts.on404 === "null") return res;
    if (res.status === 401) throw new GitHubTokenRejected("GitHub answered 401");
    if (res.status === 404 || res.status === 410) {
      // A write to a repository the token can read but not write answers 404 as well.
      if (opts.write) throw new GitHubWriteRefused("GitHub answered " + res.status);
      throw new GitHubRepoGone("repository not found");
    }
    if (res.status === 403 || res.status === 429) {
      if (res.headers.get("x-ratelimit-remaining") === "0" || res.status === 429) throw upstream("GitHub refused the request (rate limit reached, try again later)");
      if (opts.write) throw new GitHubWriteRefused("GitHub answered 403");
      throw upstream("GitHub refused the request");
    }
    if (res.status === 422) {
      const err = (await res.json().catch(() => ({}))) as { message?: string; errors?: { code?: string; field?: string }[] };
      if (err.errors?.some((e) => e.code === "already_exists")) throw new GitHubTagTaken("tag or release exists");
      throw upstream(`GitHub did not accept the request${err.message ? ": " + String(err.message).replace(/[\r\n]+/g, " ").slice(0, 200) : ""}`);
    }
    throw upstream(`GitHub answered ${res.status}`);
  }
}

function toCommit(c: ApiCommit): RemoteCommit {
  return { sha: c.sha, message: c.commit.message };
}
