// SPDX-License-Identifier: AGPL-3.0-only
import type { ReviewOutcome } from "./ports/reviews";

const TOKEN_LIKE = /(sk-ant-[A-Za-z0-9_-]+|ghp_[A-Za-z0-9]+|github_pat_[A-Za-z0-9_]+|gho_[A-Za-z0-9]+|Bearer\s+[A-Za-z0-9._-]+)/g;

/** Like TOKEN_LIKE, but long enough that a sentence about tokens in a review stays readable. */
const REAL_TOKEN = /(sk-ant-[A-Za-z0-9_-]{16,}|gh[opsur]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|Bearer\s+[A-Za-z0-9._~+/-]{20,})/g;
export const hideTokens = (text: string): string => text.replace(REAL_TOKEN, "[hidden]");

const WINDOW = 24;

/**
 * False when a report carries the credential of its own run, whole or in part, also spaced out, reversed or in a common
 * encoding. A last check behind the read-only sandbox: it cannot recognise every way to disguise a value.
 */
export function guardReport(output: unknown, secret: string | null): boolean {
  if (!secret || secret.length < WINDOW) return true;
  const compact = (s: string) => s.replace(/[^A-Za-z0-9]/g, "");
  let text = "";
  const collect = (v: unknown) => {
    if (typeof v === "string") text += `${v}\n`;
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) collect(k), collect(x);
  };
  collect(output);
  const seen = compact(text.replace(/%([0-9a-f]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16))));
  const seenLower = seen.toLowerCase();
  const contains = (value: string, hay: string) => {
    const v = compact(value);
    for (let i = 0; i + WINDOW <= v.length; i++) if (hay.includes(v.slice(i, i + WINDOW))) return true;
    return false;
  };
  if (contains(secret, seen) || contains([...secret].reverse().join(""), seen)) return false;
  if (contains(Buffer.from(secret).toString("hex"), seenLower)) return false;
  // Base64 looks different depending on where in the encoded text the value starts.
  for (const pad of [0, 1, 2]) if (contains(Buffer.concat([Buffer.alloc(pad), Buffer.from(secret)]).toString("base64").slice(4, -4), seen)) return false;
  return true;
}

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
