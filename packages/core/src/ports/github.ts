// SPDX-License-Identifier: AGPL-3.0-only

export interface GitHubViewer {
  id: string;
  login: string;
  name: string | null;
}

/** A repository as GitHub describes it. */
export interface RemoteRepo {
  id: string;
  fullName: string;
  owner: string;
  ownerType: "User" | "Organization";
  name: string;
  private: boolean;
  archived: boolean;
  defaultBranch: string;
  description: string | null;
  /** False when GitHub says that this account may only read. */
  canWrite?: boolean;
}

export interface RemotePullRequest {
  number: number;
  title: string;
  author: string | null;
  state: "open" | "closed" | "merged";
  draft: boolean;
  headRef: string;
  baseRef: string;
  headSha: string;
  url: string;
  assignees: string[];
  /** Logins asked to review; absent is the same as nobody. */
  requestedReviewers?: string[];
  labels: string[];
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
  mergedAt: Date | null;
}

export interface RemoteIssue {
  number: number;
  title: string;
  author: string | null;
  state: "open" | "closed";
  url: string;
  assignees: string[];
  labels: string[];
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
}

export interface OwnCommit {
  sha: string;
  /** First line of the message. */
  title: string;
  at: Date;
  url: string;
}

export interface ListOptions {
  /** Only items changed at or after this time. */
  since?: Date;
  /** Pages of 100 to read at most. */
  maxPages?: number;
}

export interface Listed<T> {
  items: T[];
  /** True when there was more than the page limit allowed. */
  truncated: boolean;
}

/** GitHub refused the token (revoked, expired, wrong). The connection has to be renewed. */
export class GitHubTokenRejected extends Error {}

/** The repository was deleted, renamed away or the token lost access to it. */
export class GitHubRepoGone extends Error {}

/**
 * Reads from GitHub with a person's token. The default adapter talks to the REST API of github.com or of a
 * GitHub Enterprise Server (GITHUB_API_URL); tests and other hosts can supply their own.
 */
export interface GitHubClient {
  viewer(token: string): Promise<GitHubViewer>;
  /** Every repository the token can see, up to `maxPages` pages of 100. */
  listRepositories(token: string, maxPages?: number): Promise<{ items: RemoteRepo[]; truncated: boolean }>;
  /** null when the repository does not exist or the token cannot see it. */
  getRepository(token: string, fullName: string): Promise<RemoteRepo | null>;
  /** Newest first. Throws GitHubRepoGone when the repository no longer exists or is no longer visible. */
  listPullRequests(token: string, fullName: string, options?: ListOptions): Promise<Listed<RemotePullRequest>>;
  /** Commits of one person on the default branch, newest first. Optional: without it, days show no commits. */
  listCommits?(token: string, fullName: string, options: { author: string; since: Date; until: Date }): Promise<OwnCommit[]>;
  /** Issues only (GitHub also returns pull requests here; they are left out). Newest change first. */
  listIssues(token: string, fullName: string, options?: ListOptions): Promise<Listed<RemoteIssue>>;
}
