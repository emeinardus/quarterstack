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
}

/** GitHub refused the token (revoked, expired, wrong). The connection has to be renewed. */
export class GitHubTokenRejected extends Error {}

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
}
