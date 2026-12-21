// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from "node:crypto";

const ENCODING = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32

/** Creates a ULID: 48-bit timestamp + 80 random bits, lexicographically sortable. */
export function ulid(now: number = Date.now()): string {
  let time = "";
  let t = now;
  for (let i = 0; i < 10; i++) {
    time = ENCODING[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const bytes = randomBytes(16);
  let rand = "";
  for (let i = 0; i < 16; i++) rand += ENCODING[bytes[i]! % 32];
  return time + rand;
}

export type Brand<T, B extends string> = T & { readonly __brand: B };
export type UserId = Brand<string, "UserId">;
export type ProjectId = Brand<string, "ProjectId">;
export type TaskId = Brand<string, "TaskId">;
export type NoteId = Brand<string, "NoteId">;
export type GitHubConnectionId = Brand<string, "GitHubConnectionId">;
export type TrackedRepoId = Brand<string, "TrackedRepoId">;
export type PullRequestId = Brand<string, "PullRequestId">;
export type IssueId = Brand<string, "IssueId">;
export type InboxItemId = Brand<string, "InboxItemId">;
export type BookmarkId = Brand<string, "BookmarkId">;
export type NotificationId = Brand<string, "NotificationId">;
export type SkillId = Brand<string, "SkillId">;
export type ApiTokenId = Brand<string, "ApiTokenId">;
export type CloudAccountId = Brand<string, "CloudAccountId">;
export type PushSubscriptionId = Brand<string, "PushSubscriptionId">;
export type ReviewRuleId = Brand<string, "ReviewRuleId">;
export type ReviewRunId = Brand<string, "ReviewRunId">;
export type SnippetId = Brand<string, "SnippetId">;
