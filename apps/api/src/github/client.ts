// SPDX-License-Identifier: AGPL-3.0-only
import {
  GitHubRepoGone,
  GitHubTokenRejected,
  upstream,
  type GitHubClient,
  type GitHubViewer,
  type ListOptions,
  type Listed,
  type OwnCommit, type RemoteIssue,
  type RemotePullRequest,
  type RemoteRepo,
} from "@quarterstack/core";
import { GITHUB_COM, type GitHubUrls } from "./urls";

type Fetch = typeof fetch;
const PAGE = 100;

interface ApiRepo {
  id: number;
  full_name: string;
  name: string;
  private: boolean;
  archived?: boolean;
  default_branch?: string;
  description?: string | null;
  owner: { login: string; type?: string };
  permissions?: { push?: boolean };
}

interface ApiPull {
  number: number;
  title: string;
  state: string;
  draft?: boolean;
  html_url: string;
  user: { login: string } | null;
  head: { ref: string; sha: string };
  base: { ref: string };
  assignees?: { login: string }[];
  requested_reviewers?: { login: string }[] | null;
  labels?: { name: string }[];
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  merged_at: string | null;
}

interface ApiIssue {
  number: number;
  title: string;
  state: string;
  html_url: string;
  user: { login: string } | null;
  assignees?: { login: string }[];
  labels?: ({ name: string } | string)[];
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  pull_request?: unknown;
}

/** Reads from the GitHub REST API. Errors never carry the token. */
export class FetchGitHubClient implements GitHubClient {
  constructor(
    private readonly urls: GitHubUrls = GITHUB_COM,
    private readonly http: Fetch = fetch,
    /** A GitHub App sees only the repositories of its installations, and is asked for them that way. */
    private readonly mode: "oauth" | "app" = "oauth",
  ) {}

  async viewer(token: string): Promise<GitHubViewer> {
    const res = await this.get(token, "/user");
    const u = (await res.json()) as { id: number; login: string; name: string | null };
    return { id: String(u.id), login: u.login, name: u.name ?? null };
  }

  async listRepositories(token: string, maxPages = 10): Promise<{ items: RemoteRepo[]; truncated: boolean }> {
    if (this.mode === "app") return this.listInstalledRepositories(token, maxPages);
    const items: RemoteRepo[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const res = await this.get(token, `/user/repos?per_page=${PAGE}&page=${page}&sort=full_name&affiliation=owner,collaborator,organization_member`);
      const rows = (await res.json()) as ApiRepo[];
      items.push(...rows.map(toRemote));
      if (rows.length < PAGE) return { items, truncated: false };
    }
    return { items, truncated: true };
  }

  /** At most `maxPages` pages of repositories across all installations. */
  private async listInstalledRepositories(token: string, maxPages: number): Promise<{ items: RemoteRepo[]; truncated: boolean }> {
    const installations: number[] = [];
    for (let page = 1; ; page++) {
      const body = (await (await this.get(token, `/user/installations?per_page=${PAGE}&page=${page}`)).json()) as { installations: { id: number }[] };
      installations.push(...body.installations.map((i) => i.id));
      if (body.installations.length < PAGE || page >= maxPages) break;
    }
    const byId = new Map<string, RemoteRepo>();
    let pages = 0;
    let truncated = false;
    for (const id of installations) {
      for (let page = 1; ; page++) {
        if (pages >= maxPages) {
          truncated = true;
          break;
        }
        pages++;
        const body = (await (await this.get(token, `/user/installations/${id}/repositories?per_page=${PAGE}&page=${page}`)).json()) as { repositories: ApiRepo[] };
        for (const r of body.repositories.map(toRemote)) byId.set(r.id, r);
        if (body.repositories.length < PAGE) break;
      }
    }
    return { items: [...byId.values()].sort((a, b) => a.fullName.localeCompare(b.fullName)), truncated };
  }

  async getRepository(token: string, fullName: string): Promise<RemoteRepo | null> {
    const [owner, name] = fullName.split("/");
    // "." and ".." would change the request path.
    if (!owner || !name || /^\.{1,2}$/.test(owner) || /^\.{1,2}$/.test(name)) return null;
    const res = await this.get(token, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, true);
    return res.status === 404 ? null : toRemote((await res.json()) as ApiRepo);
  }

  async listPullRequests(token: string, fullName: string, options: ListOptions = {}): Promise<Listed<RemotePullRequest>> {
    const base = repoPath(fullName);
    return this.paged<ApiPull, RemotePullRequest>(token, `${base}/pulls?state=all&sort=updated&direction=desc`, options, toPull);
  }

  async listIssues(token: string, fullName: string, options: ListOptions = {}): Promise<Listed<RemoteIssue>> {
    const base = repoPath(fullName);
    const since = options.since ? `&since=${encodeURIComponent(options.since.toISOString())}` : "";
    const r = await this.paged<ApiIssue, RemoteIssue | null>(token, `${base}/issues?state=all&sort=updated&direction=desc${since}`, options, toIssue);
    return { items: r.items.filter((i): i is RemoteIssue => i !== null), truncated: r.truncated };
  }

  /** Newest change first; stops at the first item older than `since` or after `maxPages` pages. */
  private async paged<A extends { updated_at: string }, T>(token: string, path: string, options: ListOptions, map: (a: A) => T): Promise<Listed<T>> {
    const max = options.maxPages ?? 10;
    const items: T[] = [];
    for (let page = 1; page <= max; page++) {
      const res = await this.get(token, `${path}&per_page=${PAGE}&page=${page}`, "gone");
      const rows = (await res.json()) as A[];
      for (const row of rows) {
        if (options.since && new Date(row.updated_at) < options.since) return { items, truncated: false };
        items.push(map(row));
      }
      if (rows.length < PAGE) return { items, truncated: false };
    }
    return { items, truncated: true };
  }

  async listCommits(token: string, fullName: string, options: { author: string; since: Date; until: Date }): Promise<OwnCommit[]> {
    const [owner, name] = fullName.split("/");
    if (!owner || !name) return [];
    const query = new URLSearchParams({ author: options.author, since: options.since.toISOString(), until: options.until.toISOString(), per_page: String(PAGE) });
    const res = await this.get(token, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/commits?${query}`, "empty");
    if (!res.ok) return []; // a repository without any commit answers 409
    const rows = (await res.json()) as { sha: string; html_url: string; commit: { message: string; author: { date: string } | null; committer: { date: string } | null } }[];
    return rows.map((c) => ({ sha: c.sha, title: (c.commit.message.split("\n")[0] ?? "").slice(0, 200), at: new Date(c.commit.author?.date ?? c.commit.committer?.date ?? options.since), url: c.html_url }));
  }

  private async get(token: string, path: string, on404: boolean | "gone" | "empty" = false): Promise<Response> {
    let res: Response;
    try {
      res = await this.http(this.urls.api + path, {
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "quarterstack" },
      });
    } catch {
      throw upstream("GitHub could not be reached");
    }
    if (res.ok || (on404 === true && res.status === 404)) return res;
    if (on404 === "empty" && res.status === 409) return res;
    if (on404 === "gone" && (res.status === 404 || res.status === 410)) throw new GitHubRepoGone("repository not found");
    if (res.status === 401) throw new GitHubTokenRejected("GitHub answered 401");
    if (res.status === 403 || res.status === 429) {
      const reset = res.headers.get("x-ratelimit-remaining") === "0" ? " (rate limit reached, try again later)" : "";
      throw upstream(`GitHub refused the request${reset}`);
    }
    throw upstream(`GitHub answered ${res.status}`);
  }
}

export function toRemote(r: ApiRepo): RemoteRepo {
  return {
    id: String(r.id),
    fullName: r.full_name,
    owner: r.owner.login,
    ownerType: r.owner.type === "Organization" ? "Organization" : "User",
    name: r.name,
    private: !!r.private,
    archived: !!r.archived,
    defaultBranch: r.default_branch ?? "main",
    description: r.description ?? null,
    ...(r.permissions && { canWrite: !!r.permissions.push }),
  };
}

/** "owner/name" as a request path. Dot segments would change the path, so they are not allowed. */
function repoPath(fullName: string): string {
  const [owner, name, ...rest] = fullName.split("/");
  if (!owner || !name || rest.length || /^\.{1,2}$/.test(owner) || /^\.{1,2}$/.test(name)) throw new GitHubRepoGone("not a repository name");
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}

const date = (s: string | null) => (s ? new Date(s) : null);

export function toPull(p: ApiPull): RemotePullRequest {
  return {
    number: p.number,
    title: p.title,
    author: p.user?.login ?? null,
    state: p.merged_at ? "merged" : p.state === "open" ? "open" : "closed",
    draft: !!p.draft,
    headRef: p.head.ref,
    baseRef: p.base.ref,
    headSha: p.head.sha,
    url: p.html_url,
    assignees: (p.assignees ?? []).map((a) => a.login),
    requestedReviewers: (p.requested_reviewers ?? []).map((a) => a.login),
    labels: (p.labels ?? []).map((l) => l.name),
    createdAt: new Date(p.created_at),
    updatedAt: new Date(p.updated_at),
    closedAt: date(p.closed_at),
    mergedAt: date(p.merged_at),
  };
}

/** null for pull requests, which the issues endpoint also returns. */
export function toIssue(i: ApiIssue): RemoteIssue | null {
  if (i.pull_request) return null;
  return {
    number: i.number,
    title: i.title,
    author: i.user?.login ?? null,
    state: i.state === "open" ? "open" : "closed",
    url: i.html_url,
    assignees: (i.assignees ?? []).map((a) => a.login),
    labels: (i.labels ?? []).map((l) => (typeof l === "string" ? l : l.name)),
    createdAt: new Date(i.created_at),
    updatedAt: new Date(i.updated_at),
    closedAt: date(i.closed_at),
  };
}
