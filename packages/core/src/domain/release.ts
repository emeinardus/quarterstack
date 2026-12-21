// SPDX-License-Identifier: AGPL-3.0-only

/** A release as GitHub describes it. */
export interface RemoteRelease {
  id: string;
  tagName: string;
  name: string | null;
  body: string;
  draft: boolean;
  prerelease: boolean;
  targetCommitish: string;
  url: string;
  createdAt: Date;
  publishedAt: Date | null;
}

export interface RemoteCommit {
  sha: string;
  /** Subject and body. */
  message: string;
}

export type VersionBump = "major" | "minor" | "patch" | "initial" | "none";

export interface VersionSuggestion {
  /** The proposed tag, or null when there is nothing to release or the last tag is not a version number. */
  version: string | null;
  bump: VersionBump;
  /** How many commits asked for each kind of change. */
  counts: { major: number; minor: number; patch: number };
  /** Why there is no version: nothing new, or a last tag that is not "1.2.3" / "v1.2.3". */
  reason: "no_commits" | "tag_not_a_version" | null;
}
