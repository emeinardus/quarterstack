// SPDX-License-Identifier: AGPL-3.0-only
import type { ReviewOutcome } from "./ports/reviews";

const TOKEN_LIKE = /(sk-ant-[A-Za-z0-9_-]+|ghp_[A-Za-z0-9]+|github_pat_[A-Za-z0-9_]+|gho_[A-Za-z0-9]+|Bearer\s+[A-Za-z0-9._-]+)/g;

/** Words that are safe to show: no token-like strings, one short paragraph. */
export function safeText(text: string, max = 300): string {
  const t = text.replace(TOKEN_LIKE, "[hidden]").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

const LIMIT = /(usage limit|rate.?limit|hit your limit|limit reached|too many requests|\b429\b|overloaded)/i;
const AUTH = /(invalid api key|invalid x-api-key|authentication|unauthori[sz]ed|oauth token|token (has )?(expired|revoked|invalid)|please run \/login|not logged in|\b401\b)/i;

/** When the limit resets, if Claude Code says so ("…limit reached|1760000000"). */
function resetOf(text: string): Date | null {
  const m = /\|\s*(\d{10})\b/.exec(text);
  if (m) return new Date(Number(m[1]) * 1000);
  return null;
}

/**
 * Turns what `claude -p --output-format json` printed into an outcome. Claude Code exits with 0 and `is_error: true` for
 * API errors such as a reached limit, so the exit code alone says too little.
 */
export function readClaudeResult(stdout: string, exitCode: number | null, stderr = ""): ReviewOutcome {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    // A stream or noise around the JSON: take the last line that is a JSON object.
    const last = stdout
      .trim()
      .split("\n")
      .reverse()
      .find((l) => l.trim().startsWith("{"));
    try {
      parsed = last ? JSON.parse(last) : undefined;
    } catch {
      parsed = undefined;
    }
  }
  const obj = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  const message = obj && typeof obj.result === "string" ? obj.result : "";
  if (obj?.is_error === true) {
    if (LIMIT.test(message)) return { kind: "rate_limited", resetAt: resetOf(message) };
    if (AUTH.test(message)) return { kind: "failed", reason: "Claude did not accept the sign-in (CLAUDE_CODE_OAUTH_TOKEN). Create a new token with `claude setup-token` and set it again." };
    return { kind: "failed", reason: `Claude reported an error: ${safeText(message) || "no details"}` };
  }
  if (obj && obj.structured_output !== undefined && obj.structured_output !== null) return { kind: "ok", output: obj.structured_output };
  if (exitCode !== 0 && exitCode !== null) {
    const text = `${message} ${stderr}`;
    if (LIMIT.test(text)) return { kind: "rate_limited", resetAt: resetOf(text) };
    if (AUTH.test(text)) return { kind: "failed", reason: "Claude did not accept the sign-in (CLAUDE_CODE_OAUTH_TOKEN). Create a new token with `claude setup-token` and set it again." };
    return { kind: "failed", reason: `Claude exited with code ${exitCode}${stderr.trim() ? `: ${safeText(stderr)}` : ""}` };
  }
  if (obj && obj.subtype === "error_max_turns") return { kind: "failed", reason: "Claude ran out of turns before it finished the review. Raise REVIEW_MAX_TURNS or review a smaller pull request." };
  return { kind: "failed", reason: "Claude did not return a structured report." };
}
