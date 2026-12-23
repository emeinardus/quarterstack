import { createHash } from "node:crypto";
import { GitHubTokenRejected, type GitHubClient, type GitHubService, type UserId } from "@quarterstack/core";
import type { INestApplication } from "@nestjs/common";
import { GitHubSkillHost } from "../src/github/skill-host";
import { GITHUB } from "../src/tokens";

const sha = (kind: string, text: string | Buffer) => createHash("sha1").update(`${kind} ${Buffer.byteLength(text)}\0`).update(text).digest("hex");

interface File {
  mode: string;
  sha: string;
}
type Tree = Map<string, File>;
interface Repo {
  id: number;
  private: boolean;
  archived: boolean;
  push: boolean;
  branch: string;
  head: string | null;
  protected: boolean;
}

/** The part of GitHub's REST API that skills repositories need, in memory, with the answers GitHub documents. */
export class FakeGitHost {
  readonly repos = new Map<string, Repo>();
  private readonly blobs = new Map<string, Buffer>();
  private readonly trees = new Map<string, Tree>();
  private readonly commits = new Map<string, { tree: string; parents: string[]; message: string }>();
  readonly requests: string[] = [];
  /** Runs before a branch is moved, to let "somebody else" commit first. */
  beforeMove: (() => void) | null = null;
  token = "tok";
  mayCreate = true;
  private n = 0;

  repo(name: string, extra: Partial<Repo> = {}) {
    const r: Repo = { id: ++this.n, private: true, archived: false, push: true, branch: "main", head: null, protected: false, ...extra };
    this.repos.set(name, r);
    return r;
  }

  /** A commit made outside Quarterstack. null removes a file. */
  push(name: string, files: Record<string, string | Buffer | { link: string } | null>, message = "outside") {
    const r = this.repos.get(name)!;
    const tree: Tree = new Map(r.head ? this.treeOf(r.head) : []);
    for (const [p, c] of Object.entries(files)) {
      if (c === null) tree.delete(p);
      else if (typeof c === "object" && "link" in c) tree.set(p, { mode: "120000", sha: this.blob(Buffer.from(c.link)) });
      else tree.set(p, { mode: tree.get(p)?.mode ?? (p.endsWith(".sh") ? "100755" : "100644"), sha: this.blob(Buffer.from(c)) });
    }
    r.head = this.commit(tree, r.head ? [r.head] : [], message);
  }

  files(name: string): Record<string, string> {
    const head = this.repos.get(name)?.head;
    return head ? Object.fromEntries([...this.treeOf(head)].sort().map(([p, f]) => [p, this.blobs.get(f.sha)!.toString("utf8")])) : {};
  }

  mode = (name: string, path: string) => this.treeOf(this.repos.get(name)!.head!).get(path)?.mode;

  log(name: string): string[] {
    const out: string[] = [];
    for (let c = this.repos.get(name)?.head ?? null; c; c = this.commits.get(c)!.parents[0] ?? null) out.push(this.commits.get(c)!.message);
    return out;
  }

  host = () => new GitHubSkillHost({ web: "https://github.com", api: "https://api" }, this.fetch, async () => undefined);

  private treeOf = (commit: string) => this.trees.get(this.commits.get(commit)!.tree)!;
  private blob(data: Buffer) {
    const id = sha("blob", data);
    this.blobs.set(id, data);
    return id;
  }
  private tree(t: Tree) {
    const id = sha("tree", JSON.stringify([...t].sort()));
    this.trees.set(id, t);
    return id;
  }
  private commit(t: Tree, parents: string[], message: string) {
    const tree = this.tree(t);
    const id = sha("commit", `${tree} ${parents.join()} ${message} ${++this.n}`);
    this.commits.set(id, { tree, parents, message });
    return id;
  }

  fetch = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const to = decodeURIComponent(new URL(url).pathname);
    this.requests.push(`${method} ${to}`);
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
    if (new Headers(init.headers).get("authorization") !== `Bearer ${this.token}`) return json(401, { message: "Bad credentials" });

    const create = /^\/(?:user|orgs\/([^/]+))\/repos$/.exec(to);
    if (create && method === "POST") {
      if (!this.mayCreate) return json(403, { message: "Resource not accessible by integration" });
      const full = `${create[1] ?? "ana"}/${body.name}`;
      if (this.repos.has(full)) return json(422, { message: "Repository creation failed.", errors: [{ message: "name already exists on this account" }] });
      this.repo(full, { private: body.private });
      return json(201, this.shown(full));
    }
    const m = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(to);
    const repo = m && this.repos.get(m[1]!);
    if (!m || !repo) return json(404, { message: "Not Found" });
    const rest = m[2] ?? "";
    if (rest === "") return json(200, this.shown(m[1]!));
    if (method !== "GET" && !repo.push) return json(404, { message: "Not Found" });
    if (method === "PUT" && rest.startsWith("/contents/")) {
      const tree: Tree = new Map(repo.head ? this.treeOf(repo.head) : []);
      tree.set(rest.slice(10), { mode: "100644", sha: this.blob(Buffer.from(body.content, "base64")) });
      repo.head = this.commit(tree, repo.head ? [repo.head] : [], body.message);
      return json(201, { commit: { sha: repo.head } });
    }
    if (!repo.head) return json(409, { message: "Git Repository is empty." });
    let x: RegExpExecArray | null;
    if ((x = /^\/git\/ref\/heads\/(.+)$/.exec(rest))) return x[1] === repo.branch ? json(200, { object: { sha: repo.head } }) : json(404, { message: "Not Found" });
    if ((x = /^\/git\/commits\/(\w+)$/.exec(rest))) return json(200, { tree: { sha: this.commits.get(x[1]!)!.tree } });
    if ((x = /^\/git\/trees\/(\w+)$/.exec(rest))) return json(200, { truncated: false, tree: [...this.treeOf(x[1]!)].map(([path, f]) => ({ path, mode: f.mode, type: "blob", sha: f.sha, size: this.blobs.get(f.sha)!.length })) });
    if ((x = /^\/git\/blobs\/(\w+)$/.exec(rest))) return json(200, { content: this.blobs.get(x[1]!)!.toString("base64").replace(/(.{60})/g, "$1\n"), encoding: "base64" });
    if (rest === "/git/blobs") return json(201, { sha: this.blob(Buffer.from(body.content, body.encoding)) });
    if (rest === "/git/trees") {
      const tree: Tree = new Map(this.trees.get(body.base_tree)!);
      for (const e of body.tree) {
        if (e.sha === null) {
          if (!tree.delete(e.path)) return json(422, { message: "GitRPC::BadObjectState" });
        } else tree.set(e.path, { mode: e.mode, sha: e.sha ?? this.blob(Buffer.from(e.content)) });
      }
      return json(201, { sha: this.tree(tree) });
    }
    if (rest === "/git/commits") {
      const id = sha("commit", `${body.tree} ${body.parents} ${body.message} ${++this.n}`);
      this.commits.set(id, { tree: body.tree, parents: body.parents, message: body.message });
      return json(201, { sha: id });
    }
    if (method === "PATCH" && rest === `/git/refs/heads/${repo.branch}`) {
      const hook = this.beforeMove;
      this.beforeMove = null;
      hook?.();
      if (repo.protected) return json(422, { message: "Changes must be made through a pull request." });
      if (this.commits.get(body.sha)!.parents[0] !== repo.head) return json(422, { message: "Update is not a fast forward" });
      repo.head = body.sha;
      return json(200, { object: { sha: body.sha } });
    }
    return json(404, { message: "Not Found" });
  }) as typeof fetch;

  private shown(full: string) {
    const r = this.repos.get(full)!;
    return { id: r.id, full_name: full, private: r.private, archived: r.archived, default_branch: r.branch, permissions: { push: r.push } };
  }
}

/** Answers who the token belongs to; nothing else is asked in these tests. */
export const fakeViewer = (token = "tok") => ({ viewer: async (t: string) => { if (t !== token) throw new GitHubTokenRejected("no"); return { id: "1", login: "ana", name: "Ana" }; } }) as unknown as GitHubClient;

/** What readyApp needs so that people can keep skills. */
export function skillDeps(git = new FakeGitHost()) {
  return { git, deps: { githubClient: fakeViewer(git.token), skillHost: git.host() } };
}

/** Connects a GitHub account for this person and returns the id of the connection. */
export async function connectAccount(app: INestApplication, me: { get: (url: string) => PromiseLike<{ body: { user?: { id: string }; id?: string } }> }, token = "tok"): Promise<string> {
  const body = (await me.get("/api/v1/me")).body;
  return (await app.get<GitHubService>(GITHUB, { strict: false }).connect((body.user?.id ?? body.id) as UserId, { token, scopes: "repo" })).id;
}
