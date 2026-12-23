// SPDX-License-Identifier: AGPL-3.0-only
import type { GitHubConnectionId, ProjectId, SkillId, UserId } from "./ids";

/** One file of a skill folder. `path` is relative to the skill folder, with forward slashes. */
export interface SkillFile {
  path: string;
  data: Uint8Array;
}

/** What a stored version knows about one of its files; the bytes live apart, by hash. */
export interface SkillFileRef {
  path: string;
  sha256: string;
  size: number;
}

/** A skill: name and description are read from SKILL.md of the current version, never typed twice. */
export interface Skill {
  id: SkillId;
  ownerId: UserId;
  name: string;
  description: string;
  /** Number of the current version, counting from 1. */
  version: number;
  /** Its folder in the skills repository; null while it is not in there. */
  path: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SkillVersion {
  skillId: SkillId;
  number: number;
  name: string;
  description: string;
  /** Why the version exists: "created", "imported", "edited", "restored from 3", or a note. */
  label: string | null;
  createdAt: Date;
  files: SkillFileRef[];
}

export interface SkillSummary extends Skill {
  fileCount: number;
  totalSize: number;
  projectIds: ProjectId[];
}

/** A folder in the repository that looks like a skill but cannot be used, and why. */
export interface SkillProblem {
  path: string;
  message: string;
}

/** The repository a person's skills live in. What Quarterstack keeps itself is a working copy of it. */
export interface SkillStorage {
  ownerId: UserId;
  provider: "github";
  connectionId: GitHubConnectionId;
  /** The host's id of the repository; survives a rename. */
  repoId: string;
  fullName: string;
  branch: string;
  private: boolean;
  url: string;
  /** The commit the working copy matches; null before the first reading. */
  commit: string | null;
  checkedAt: Date | null;
  /** Why the last reading failed, in words that are safe to show. */
  error: string | null;
  problems: SkillProblem[];
  createdAt: Date;
}
