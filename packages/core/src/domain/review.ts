// SPDX-License-Identifier: AGPL-3.0-only
import type { ReviewRuleId, ReviewRunId, SkillId, TrackedRepoId, UserId } from "./ids";

export const FINDING_SEVERITIES = ["blocker", "hint", "nit"] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

export interface ReviewFinding {
  /** File in the repository, or null for a remark about the pull request as a whole. */
  path: string | null;
  /** Line in the new version of the file, or null. */
  line: number | null;
  severity: FindingSeverity;
  title: string | null;
  text: string;
}

/** What Claude returns. Checked against a fixed schema before anything is saved or posted. */
export interface ReviewReport {
  summary: string;
  findings: ReviewFinding[];
}

/** Which pull requests may be reviewed, and with which skill. Nothing is built in. */
export interface ReviewRule {
  id: ReviewRuleId;
  ownerId: UserId;
  name: string;
  /** Pattern for "owner/name" of the repository; `*` matches any text. */
  repoPattern: string;
  /** Pattern for the branch the pull request wants to merge into, e.g. `main` or `release/*`. */
  basePattern: string;
  /** The skill with the review instructions; null uses the default skill that ships with Quarterstack. */
  skillId: SkillId | null;
  active: boolean;
  /** Post the review to GitHub right after the run instead of waiting for a click. */
  autoPost: boolean;
  /** Ask for changes (instead of only commenting) when there is at least one blocker. Approving is never done. */
  requestChanges: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type ReviewRunStatus = "queued" | "running" | "done" | "failed" | "posting" | "posted";

export type ReviewEvent = "COMMENT" | "REQUEST_CHANGES";

export interface ReviewRun {
  id: ReviewRunId;
  ownerId: UserId;
  repositoryId: TrackedRepoId;
  repoFullName: string;
  pullNumber: number;
  pullTitle: string;
  ruleId: ReviewRuleId | null;
  skillId: SkillId | null;
  skillName: string | null;
  skillVersion: number | null;
  /** The commit that is reviewed, pinned when the review was started. */
  headSha: string;
  baseRef: string;
  status: ReviewRunStatus;
  /** What the run is doing now, in words. */
  step: string | null;
  /** Why it failed, in words that are safe to show. */
  error: string | null;
  report: ReviewReport | null;
  /** Lines of each file that GitHub accepts comments on (from the reviewed diff). */
  commentable: Record<string, [number, number][]>;
  autoPost: boolean;
  requestChanges: boolean;
  postedEvent: ReviewEvent | null;
  postedUrl: string | null;
  postedComments: number | null;
  postedAt: Date | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}
