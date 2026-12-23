// SPDX-License-Identifier: AGPL-3.0-only
import { BranchMoved, DomainError, GitHubTokenRejected, invalid, upstream, type HostedChange, type HostedEntry, type HostedRepo, type SkillHost } from "@quarterstack/core";
import { GITHUB_COM, type GitHubUrls } from "./urls";

type Fetch = typeof fetch;

interface ApiRepo {
  id: number;
  full_name: string;
  private: boolean;
  archived?: boolean;
  default_branch?: string;
  html_url?: string;
  permissions?: { push?: boolean };
}

const FILE_MODES = new Set(["100644", "100755"]);
/** Text up to this size travels inside the tree; everything else as a blob of its own. */
const INLINE = 100_000;
const NO_WRITE = "GitHub refused to write. The connected account needs write access to this repository; with a GitHub App also “Contents: read and write”";
const NO_CREATE = "GitHub refused to create the repository. With a GitHub App it needs “Administration: read and write”; an organization may also forbid it. Create it on GitHub and choose it from the list instead";

/** Skills repositories on github.com or a GitHub Enterprise Server, through the Git data API. Errors never carry the token. */
export class GitHubSkillHost implements SkillHost {
  constructor(
    private readonly urls: GitHubUrls = GITHUB_COM,
    private readonly http: Fetch = fetch,
    private readonly wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  async getRepository(token: string, fullName: string): Promise<HostedRepo | null> {
    const res = await this.send(token, "GET", path(fullName));
    if (res.status === 404) return null;
    return this.toRepo((await this.ok(res)) as ApiRepo);
  }

  async createRepository(token: string, input: { organization: string | null; name: string; private: boolean; description: string }): Promise<HostedRepo> {
    const res = await this.send(token, "POST", input.organization ? `/orgs/${encodeURIComponent(input.organization)}/repos` : "/user/repos", { name: input.name, private: input.private, description: input.description });
    if (res.status === 422) throw invalid("name", `GitHub did not accept “${input.name}”; most likely you already have a repository of that name. Choose it from the list or take another name`);
    if (res.status === 403 || res.status === 404) throw new DomainError("conflict", NO_CREATE);
    return this.toRepo((await this.ok(res)) as ApiRepo);
  }

  async head(token: string, fullName: string, branch: string): Promise<string | null> {
    const res = await this.send(token, "GET", `${path(fullName)}/git/ref/heads/${segments(branch)}`);
    if (res.status === 409) return null; // "Git Repository is empty."
    if (res.status === 404) {
      // The same answer for a repository that is gone and for a branch that is.
      const repo = await this.getRepository(token, fullName);
      throw new DomainError("conflict", repo ? `the branch ${branch} is gone from ${fullName}; choose the repository again` : `${fullName} no longer exists or this account lost access to it; choose a repository again`);
    }
    return ((await this.ok(res)) as { object: { sha: string } }).object.sha;
  }

  async initialise(token: string, fullName: string, file: { path: string; data: Uint8Array }, message: string): Promise<string> {
    for (let attempt = 1; ; attempt++) {
      const res = await this.send(token, "PUT", `${path(fullName)}/contents/${segments(file.path)}`, { message, content: base64(file.data) });
      // A repository made a second ago may not be ready everywhere yet.
      if ((res.status === 404 || res.status === 409) && attempt < 4) {
        await this.wait(500 * attempt);
        continue;
      }
      return ((await this.written(res)) as { commit: { sha: string } }).commit.sha;
    }
  }

  async listFiles(token: string, fullName: string, commit: string): Promise<HostedEntry[]> {
    const body = (await this.ok(await this.send(token, "GET", `${path(fullName)}/git/trees/${commit}?recursive=1`))) as { truncated?: boolean; tree: { path: string; mode: string; type: string; sha: string; size?: number }[] };
    if (body.truncated) throw new DomainError("conflict", `${fullName} has too many files to serve as a place for skills; choose a repository of its own`);
    return body.tree
      .filter((e) => e.type !== "tree")
      .map((e) => ({ path: e.path, sha: e.sha, mode: e.mode, type: e.type === "blob" && FILE_MODES.has(e.mode) ? "file" : "other", size: e.size ?? 0 }));
  }

  async readFile(token: string, fullName: string, sha: string): Promise<Uint8Array> {
    const body = (await this.ok(await this.send(token, "GET", `${path(fullName)}/git/blobs/${sha}`))) as { content: string };
    return new Uint8Array(Buffer.from(body.content, "base64"));
  }

  async commit(token: string, fullName: string, input: { branch: string; parent: string; message: string; changes: HostedChange[] }): Promise<string> {
    const git = `${path(fullName)}/git`;
    const parent = (await this.ok(await this.send(token, "GET", `${git}/commits/${input.parent}`))) as { tree: { sha: string } };
    const tree: object[] = [];
    for (const c of input.changes) {
      if ("remove" in c) tree.push({ path: c.path, mode: "100644", type: "blob", sha: null });
      else if ("sha" in c) tree.push({ path: c.path, mode: c.mode, type: c.mode === "160000" ? "commit" : "blob", sha: c.sha });
      else {
        const text = c.data.length <= INLINE ? utf8(c.data) : null;
        const entry = { path: c.path, mode: c.mode ?? "100644", type: "blob" };
        if (text !== null) tree.push({ ...entry, content: text });
        else tree.push({ ...entry, sha: ((await this.written(await this.send(token, "POST", `${git}/blobs`, { content: base64(c.data), encoding: "base64" }))) as { sha: string }).sha });
      }
    }
    const made = (await this.written(await this.send(token, "POST", `${git}/trees`, { base_tree: parent.tree.sha, tree }))) as { sha: string };
    const commit = (await this.written(await this.send(token, "POST", `${git}/commits`, { message: input.message, tree: made.sha, parents: [input.parent] }))) as { sha: string };
    const res = await this.send(token, "PATCH", `${git}/refs/heads/${segments(input.branch)}`, { sha: commit.sha, force: false });
    if (res.status === 422) {
      const reason = await message(res);
      if (/fast.?forward/i.test(reason)) throw new BranchMoved("the branch has moved");
      throw new DomainError("conflict", `GitHub does not allow a commit to the branch ${input.branch} (is it protected?)`);
    }
    await this.written(res);
    return commit.sha;
  }

  private toRepo(r: ApiRepo): HostedRepo {
    return {
      id: String(r.id),
      fullName: r.full_name,
      private: !!r.private,
      archived: !!r.archived,
      canWrite: r.permissions?.push !== false,
      defaultBranch: r.default_branch || "main",
      url: `${this.urls.web.replace(/\/+$/, "")}/${r.full_name}`,
    };
  }

  private async send(token: string, method: string, to: string, body?: object): Promise<Response> {
    let res: Response;
    try {
      res = await this.http(this.urls.api + to, {
        method,
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "quarterstack", ...(body && { "content-type": "application/json" }) },
        body: body && JSON.stringify(body),
      });
    } catch {
      throw upstream("GitHub could not be reached");
    }
    if (res.status === 401) throw new GitHubTokenRejected("GitHub answered 401");
    if (res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0")) throw upstream("GitHub refused the request (rate limit reached, try again later)");
    return res;
  }

  private async ok(res: Response): Promise<unknown> {
    if (res.ok) return res.json();
    if (res.status === 403) throw upstream("GitHub refused the request");
    throw upstream(`GitHub answered ${res.status}`);
  }

  /** GitHub answers 404 instead of 403 when a token may read but not write. */
  private async written(res: Response): Promise<unknown> {
    if (res.status === 403 || res.status === 404) throw new DomainError("conflict", NO_WRITE);
    return this.ok(res);
  }
}

const base64 = (data: Uint8Array) => Buffer.from(data).toString("base64");
const segments = (p: string) => p.split("/").map(encodeURIComponent).join("/");

function utf8(data: Uint8Array): string | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

async function message(res: Response): Promise<string> {
  try {
    return String(((await res.json()) as { message?: unknown }).message ?? "");
  } catch {
    return "";
  }
}

/** "owner/name" as a request path. Dot segments would change the path, so they are not allowed. */
function path(fullName: string): string {
  const [owner, name, ...rest] = fullName.split("/");
  if (!owner || !name || rest.length || /^\.{1,2}$/.test(owner) || /^\.{1,2}$/.test(name)) throw invalid("fullName", "not a repository name");
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}
