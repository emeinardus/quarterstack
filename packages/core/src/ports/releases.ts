// SPDX-License-Identifier: AGPL-3.0-only
import type { RemoteCommit, RemoteRelease } from "../domain/release";

export interface NewRelease {
  tagName: string;
  targetCommitish: string;
  name: string;
  body: string;
  draft: boolean;
  prerelease: boolean;
  makeLatest: boolean;
}

/** The token may read the repository but not write to it (no `repo` scope, or no write role). */
export class GitHubWriteRefused extends Error {}

/** GitHub says the tag or release already exists. */
export class GitHubTagTaken extends Error {}

/**
 * Reads and writes releases on GitHub with a person's token. Writing is limited to creating a release, publishing a
 * draft and asking GitHub for generated notes; nothing else is ever written.
 */
export interface ReleaseClient {
  /** Newest first, drafts included when the token may see them. */
  listReleases(token: string, fullName: string, limit: number): Promise<RemoteRelease[]>;
  /**
   * Commits on `head` that are not in `base`, newest first (at most `limit`). Without a base it is the latest commits
   * of `head`. Returns null when `base` does not exist (any more).
   */
  commitsSince(token: string, fullName: string, base: string | null, head: string, limit: number): Promise<{ commits: RemoteCommit[]; total: number } | null>;
  tagExists(token: string, fullName: string, tag: string): Promise<boolean>;
  branchExists(token: string, fullName: string, branch: string): Promise<boolean>;
  generateNotes(token: string, fullName: string, input: { tagName: string; targetCommitish: string; previousTagName?: string }): Promise<{ name: string; body: string }>;
  createRelease(token: string, fullName: string, input: NewRelease): Promise<RemoteRelease>;
  /** Turns a draft into a published release. */
  publishRelease(token: string, fullName: string, releaseId: string, makeLatest: boolean): Promise<RemoteRelease>;
}
