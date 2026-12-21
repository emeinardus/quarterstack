// SPDX-License-Identifier: AGPL-3.0-only
import type { ProjectId, SkillId, UserId } from "./ids";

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
