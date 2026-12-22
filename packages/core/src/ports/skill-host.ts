// SPDX-License-Identifier: AGPL-3.0-only

/** A Git repository at a host, as far as storing skills needs to know it. */
export interface HostedRepo {
  /** Stays the same when the repository is renamed. */
  id: string;
  fullName: string;
  private: boolean;
  archived: boolean;
  /** False when the host says that this account may not write. */
  canWrite: boolean;
  defaultBranch: string;
  /** Where a person looks at it. */
  url: string;
}

/** One file of a commit. Links and submodules come as "other": they are kept, never read. */
export interface HostedEntry {
  path: string;
  /** Git's own hash of the content. */
  sha: string;
  mode: string;
  type: "file" | "other";
  size: number;
}

/** What a commit does to one path: new content, a file the repository already holds, or nothing left there. */
export type HostedChange = { path: string; data: Uint8Array; mode?: string } | { path: string; sha: string; mode: string } | { path: string; remove: true };

/** Somebody else committed first; read again, then try again. */
export class BranchMoved extends Error {}

/**
 * The Git host behind the skills manager. GitHub is the adapter that ships; GitLab, Gitea and others can follow with
 * the same few calls. Errors are DomainErrors with words that are safe to show, or GitHubTokenRejected.
 */
export interface SkillHost {
  /** Null when it does not exist or the account cannot see it. */
  getRepository(token: string, fullName: string): Promise<HostedRepo | null>;
  /** A new, empty repository. `organization` null: under the account itself. */
  createRepository(token: string, input: { organization: string | null; name: string; private: boolean; description: string }): Promise<HostedRepo>;
  /** The newest commit of the branch; null while the repository is empty. */
  head(token: string, fullName: string, branch: string): Promise<string | null>;
  /** The first commit of an empty repository, holding one file. Returns the commit. */
  initialise(token: string, fullName: string, file: { path: string; data: Uint8Array }, message: string): Promise<string>;
  listFiles(token: string, fullName: string, commit: string): Promise<HostedEntry[]>;
  readFile(token: string, fullName: string, sha: string): Promise<Uint8Array>;
  /** All changes in one commit on top of `parent`. Throws BranchMoved when the branch is no longer there. */
  commit(token: string, fullName: string, input: { branch: string; parent: string; message: string; changes: HostedChange[] }): Promise<string>;
}
