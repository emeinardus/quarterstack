// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, timingSafeEqual } from "node:crypto";
import type { WebhookChange } from "@quarterstack/core";
import { z } from "zod";
import { toIssue, toPull, toRemote } from "./client";

/** `X-Hub-Signature-256: sha256=<hex>` is HMAC-SHA256 of the exact bytes GitHub sent, keyed with the shared secret. */
export function signatureMatches(secret: string, rawBody: Buffer, header: string | undefined): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("hex"));
  const given = Buffer.from(header.slice("sha256=".length));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const login = z.object({ login: z.string() });
const date = z.string().min(1);
const repoSchema = z.object({
  id: z.number(),
  full_name: z.string(),
  name: z.string(),
  private: z.boolean().optional(),
  archived: z.boolean().optional(),
  default_branch: z.string().nullish(),
  description: z.string().nullish(),
  owner: z.object({ login: z.string(), type: z.string().optional() }),
});
const pullSchema = z.object({
  number: z.number(),
  title: z.string(),
  state: z.string(),
  draft: z.boolean().optional(),
  html_url: z.string(),
  user: login.nullable().optional().transform((u) => u ?? null),
  head: z.object({ ref: z.string(), sha: z.string() }),
  base: z.object({ ref: z.string() }),
  assignees: z.array(login).max(100).optional(),
  requested_reviewers: z.array(login).max(100).optional(),
  labels: z.array(z.object({ name: z.string() })).max(100).optional(),
  created_at: date,
  updated_at: date,
  closed_at: z.string().nullable().optional().transform((v) => v ?? null),
  merged_at: z.string().nullable().optional().transform((v) => v ?? null),
});
const issueSchema = z.object({
  number: z.number(),
  title: z.string(),
  state: z.string(),
  html_url: z.string(),
  user: login.nullable().optional().transform((u) => u ?? null),
  assignees: z.array(login).max(100).optional(),
  labels: z.array(z.union([z.object({ name: z.string() }), z.string()])).max(100).optional(),
  created_at: date,
  updated_at: date,
  closed_at: z.string().nullable().optional().transform((v) => v ?? null),
  pull_request: z.unknown().optional(),
});

export type ParsedWebhook = { type: "ping" } | { type: "ignored"; event: string } | { type: "change"; change: WebhookChange };

/** Turns a webhook into a change. Throws a ZodError when the payload is not shaped as GitHub documents it. */
export function parseWebhook(event: string, body: unknown): ParsedWebhook {
  if (event === "ping") return { type: "ping" };
  if (event === "pull_request") {
    const p = z.object({ action: z.string().optional(), repository: repoSchema, pull_request: pullSchema }).parse(body);
    return { type: "change", change: { kind: "pull_request", githubRepoId: String(p.repository.id), private: p.repository.private === true, pull: toPull(p.pull_request as never), ...(p.action ? { action: p.action } : {}) } };
  }
  if (event === "issues") {
    const p = z.object({ action: z.string().optional(), repository: repoSchema, issue: issueSchema }).parse(body);
    const issue = toIssue(p.issue as never);
    return issue ? { type: "change", change: { kind: "issue", githubRepoId: String(p.repository.id), private: p.repository.private === true, issue, ...(p.action ? { action: p.action } : {}) } } : { type: "ignored", event };
  }
  if (event === "repository") {
    const p = z.object({ action: z.string(), repository: repoSchema }).parse(body);
    return { type: "change", change: { kind: "repository", action: p.action, repo: toRemote(p.repository as never) } };
  }
  return { type: "ignored", event };
}
