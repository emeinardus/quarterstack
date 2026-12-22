// SPDX-License-Identifier: AGPL-3.0-only
import type { GitHubConnectionId, IssueId, ProjectId, PullRequestId, TrackedRepoId, UserId } from "./ids";
import type { EncryptedValue } from "../ports/infrastructure";

/** A GitHub account a person connected. The token is stored encrypted and never leaves the backend. */
export interface GitHubConnection {
  id: GitHubConnectionId;
  userId: UserId;
  githubUserId: string;
  login: string;
  /** Scopes GitHub granted, as GitHub reports them (comma separated). Empty for GitHub Apps. */
  scopes: string;
  token: EncryptedValue;
  /** Set when GitHub says the token expires (GitHub App user tokens). */
  expiresAt: Date | null;
  /** GitHub Apps only: trades for a new token once the old one runs out. */
  refreshToken: EncryptedValue | null;
  createdAt: Date;
  updatedAt: Date;
}

/** What the API shows about a connection: everything except the token. */
export interface GitHubConnectionInfo {
  id: GitHubConnectionId;
  login: string;
  scopes: string;
  expired: boolean;
  createdAt: Date;
}

/** A repository the person chose to track. */
export interface TrackedRepo {
  id: TrackedRepoId;
  ownerId: UserId;
  connectionId: GitHubConnectionId;
  githubId: string;
  fullName: string;
  ownerLogin: string;
  name: string;
  private: boolean;
  archived: boolean;
  defaultBranch: string;
  projectId: ProjectId | null;
  /** When the pull requests and issues were last fetched; null before the first sync. */
  syncedAt: Date | null;
  /** Why the last sync failed, in words that are safe to show; null when it worked. */
  syncError: string | null;
  /** When a webhook from GitHub last arrived for this repository; null if none ever did. */
  webhookAt: Date | null;
  /** False when GitHub said that the person's account cannot see the repository any more. */
  accessOk?: boolean;
  /** When GitHub was last asked that; null or absent: never. */
  accessCheckedAt?: Date | null;
  createdAt: Date;
}

export type PullRequestState = "open" | "closed" | "merged";
export type IssueState = "open" | "closed";

export interface PullRequest {
  id: PullRequestId;
  repositoryId: TrackedRepoId;
  repoFullName: string;
  projectId: ProjectId | null;
  number: number;
  title: string;
  author: string | null;
  state: PullRequestState;
  draft: boolean;
  headRef: string;
  baseRef: string;
  headSha: string;
  url: string;
  assignees: string[];
  requestedReviewers?: string[];
  labels: string[];
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
  mergedAt: Date | null;
}

export interface Issue {
  id: IssueId;
  repositoryId: TrackedRepoId;
  repoFullName: string;
  projectId: ProjectId | null;
  number: number;
  title: string;
  author: string | null;
  state: IssueState;
  url: string;
  assignees: string[];
  labels: string[];
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
}
