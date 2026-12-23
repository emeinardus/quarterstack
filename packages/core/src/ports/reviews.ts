// SPDX-License-Identifier: AGPL-3.0-only
import type { RemotePullRequest } from "./github";
import type { ReviewEvent } from "../domain/review";

/** The token may not review this pull request (no write access), or the pull request is gone. */
export class GitHubReviewRefused extends Error {}
/** GitHub does not accept the review as sent (for example an inline comment on a line that is not in the diff). */
export class GitHubReviewRejected extends Error {}

export interface ReviewToPost {
  commitId: string;
  event: ReviewEvent;
  body: string;
  comments: { path: string; line: number; side: "RIGHT"; body: string }[];
}

/** The reads and the single write Quarterstack does on GitHub for reviews. */
export interface ReviewGitHub {
  getPull(token: string, fullName: string, number: number): Promise<RemotePullRequest | null>;
  /** The diff between the base branch and a commit, as unified diff text. `truncated` when it is longer than `maxBytes`. */
  getDiff(token: string, fullName: string, base: string, head: string, maxBytes: number): Promise<{ diff: string; truncated: boolean }>;
  /** Posts one review. This is the only thing ever written; nothing is merged, approved or edited. */
  createReview(token: string, fullName: string, number: number, review: ReviewToPost): Promise<{ url: string }>;
}

export interface WorkspaceRequest {
  token: string;
  fullName: string;
  sha: string;
  diff: string;
  meta: { repository: string; number: number; title: string; base: string; head: string; sha: string };
  /** Text files of the review skill, kept next to the checkout for the review to read. */
  skillFiles: { path: string; content: string }[];
}

/** A throwaway, read-only copy of the code to review. Anything that could change how Claude behaves is removed from it. */
export interface ReviewWorkspace {
  dir: string;
  dispose(): Promise<void>;
}

export interface ReviewWorkspaces {
  create(request: WorkspaceRequest): Promise<ReviewWorkspace>;
}

export interface ReviewJob {
  runId: string;
  workDir: string;
  systemPrompt: string;
  prompt: string;
  /** JSON schema of the report Claude has to answer with. */
  schema: object;
  model: string | null;
  maxTurns: number;
  timeoutMs: number;
}

export type ReviewOutcome = { kind: "ok"; output: unknown } | { kind: "rate_limited"; resetAt: Date | null } | { kind: "failed"; reason: string };

export interface RunnerStatus {
  kind: "off" | "docker" | "local";
  ready: boolean;
  /** Words for people: what is missing, or what is used. */
  detail: string;
  version: string | null;
}

/** Runs Claude Code on a prepared workspace. Adapters decide where (a throwaway container, or this machine). */
export interface ReviewRunner {
  readonly kind: RunnerStatus["kind"];
  status(): Promise<RunnerStatus>;
  run(job: ReviewJob): Promise<ReviewOutcome>;
}

/** A failure whose message is written for people and safe to show. */
export class ReviewFailure extends Error {}
