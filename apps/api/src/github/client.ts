// SPDX-License-Identifier: AGPL-3.0-only
import { GitHubTokenRejected, upstream, type GitHubClient, type GitHubViewer, type RemoteRepo } from "@quarterdeck/core";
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
}

/** Reads from the GitHub REST API. Errors never carry the token. */
export class FetchGitHubClient implements GitHubClient {
  constructor(
    private readonly urls: GitHubUrls = GITHUB_COM,
    private readonly http: Fetch = fetch,
  ) {}

  async viewer(token: string): Promise<GitHubViewer> {
    const res = await this.get(token, "/user");
    const u = (await res.json()) as { id: number; login: string; name: string | null };
    return { id: String(u.id), login: u.login, name: u.name ?? null };
  }

  async listRepositories(token: string, maxPages = 10): Promise<{ items: RemoteRepo[]; truncated: boolean }> {
    const items: RemoteRepo[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const res = await this.get(token, `/user/repos?per_page=${PAGE}&page=${page}&sort=full_name&affiliation=owner,collaborator,organization_member`);
      const rows = (await res.json()) as ApiRepo[];
      items.push(...rows.map(toRemote));
      if (rows.length < PAGE) return { items, truncated: false };
    }
    return { items, truncated: true };
  }

  async getRepository(token: string, fullName: string): Promise<RemoteRepo | null> {
    const [owner, name] = fullName.split("/");
    // "." and ".." would change the request path.
    if (!owner || !name || /^\.{1,2}$/.test(owner) || /^\.{1,2}$/.test(name)) return null;
    const res = await this.get(token, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, true);
    return res.status === 404 ? null : toRemote((await res.json()) as ApiRepo);
  }

  private async get(token: string, path: string, allow404 = false): Promise<Response> {
    let res: Response;
    try {
      res = await this.http(this.urls.api + path, {
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "quarterdeck" },
      });
    } catch {
      throw upstream("GitHub could not be reached");
    }
    if (res.ok || (allow404 && res.status === 404)) return res;
    if (res.status === 401) throw new GitHubTokenRejected("GitHub answered 401");
    if (res.status === 403 || res.status === 429) {
      const reset = res.headers.get("x-ratelimit-remaining") === "0" ? " (rate limit reached, try again later)" : "";
      throw upstream(`GitHub refused the request${reset}`);
    }
    throw upstream(`GitHub answered ${res.status}`);
  }
}

function toRemote(r: ApiRepo): RemoteRepo {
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
  };
}
