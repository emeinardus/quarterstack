// SPDX-License-Identifier: AGPL-3.0-only
import { GitHubRepoGone, GitHubReviewRefused, GitHubReviewRejected, GitHubTokenRejected, upstream, type RemotePullRequest, type ReviewGitHub, type ReviewToPost } from "@quarterstack/core";
import { toPull } from "./client";
import { GITHUB_COM, type GitHubUrls } from "./urls";

type Fetch = typeof fetch;

function repoPath(fullName: string): string {
  const [owner, name, ...rest] = fullName.split("/");
  if (!owner || !name || rest.length || /^\.{1,2}$/.test(owner) || /^\.{1,2}$/.test(name)) throw new GitHubRepoGone("not a repository name");
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}

/**
 * Reads a pull request and its diff, and posts one review. The only request that changes anything is
 * `POST /pulls/{n}/reviews`; Quarterstack never approves, merges, edits or closes. Errors never carry the token.
 */
export class FetchReviewClient implements ReviewGitHub {
  constructor(
    private readonly urls: GitHubUrls = GITHUB_COM,
    private readonly http: Fetch = fetch,
  ) {}

  async getPull(token: string, fullName: string, number: number): Promise<RemotePullRequest | null> {
    if (!Number.isSafeInteger(number) || number < 1) return null;
    const res = await this.send(token, "GET", `${repoPath(fullName)}/pulls/${number}`, undefined, { on404: "null" });
    if (res.status === 404) return null;
    return toPull((await res.json()) as Parameters<typeof toPull>[0]);
  }

  async getDiff(token: string, fullName: string, base: string, head: string, maxBytes: number): Promise<{ diff: string; truncated: boolean }> {
    const basehead = `${encodeURIComponent(base)}...${encodeURIComponent(head)}`;
    const res = await this.send(token, "GET", `${repoPath(fullName)}/compare/${basehead}`, undefined, { accept: "application/vnd.github.diff" });
    const reader = res.body?.getReader();
    if (!reader) return { diff: "", truncated: false };
    const chunks: Uint8Array[] = [];
    let size = 0;
    let truncated = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        truncated = true;
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(value);
    }
    return { diff: truncated ? "" : Buffer.concat(chunks).toString("utf8"), truncated };
  }

  async createReview(token: string, fullName: string, number: number, review: ReviewToPost): Promise<{ url: string }> {
    const res = await this.send(
      token,
      "POST",
      `${repoPath(fullName)}/pulls/${number}/reviews`,
      { commit_id: review.commitId, event: review.event, body: review.body, comments: review.comments },
      { write: true },
    );
    const r = (await res.json()) as { html_url?: string };
    return { url: r.html_url ?? "" };
  }

  private async send(token: string, method: "GET" | "POST", path: string, body?: unknown, opts: { write?: boolean; on404?: "null"; accept?: string } = {}): Promise<Response> {
    let res: Response;
    try {
      res = await this.http(this.urls.api + path, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          accept: opts.accept ?? "application/vnd.github+json",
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
      if (opts.write) throw new GitHubReviewRefused("GitHub answered " + res.status);
      throw new GitHubRepoGone("not found");
    }
    if (res.status === 403 || res.status === 429) {
      if (res.headers.get("x-ratelimit-remaining") === "0" || res.status === 429) throw upstream("GitHub refused the request (rate limit reached, try again later)");
      if (opts.write) throw new GitHubReviewRefused("GitHub answered 403");
      throw upstream("GitHub refused the request");
    }
    if (res.status === 406 || res.status === 413) throw upstream("GitHub could not produce the diff (the pull request is too large)");
    if (res.status === 422) {
      if (opts.write) throw new GitHubReviewRejected("GitHub did not accept the review");
      throw upstream("GitHub did not accept the request");
    }
    throw upstream(`GitHub answered ${res.status}`);
  }
}
