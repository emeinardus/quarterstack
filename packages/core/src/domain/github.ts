// SPDX-License-Identifier: AGPL-3.0-only
import type { GitHubConnectionId, ProjectId, TrackedRepoId, UserId } from "./ids";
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
  createdAt: Date;
}
