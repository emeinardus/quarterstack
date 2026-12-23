// SPDX-License-Identifier: AGPL-3.0-only
import { hideTokens } from "./review-claude-output";
import { FINDING_SEVERITIES, type FindingSeverity, type ReviewEvent, type ReviewFinding, type ReviewReport } from "./domain/review";

export const SUMMARY_MAX = 8000;
export const FINDINGS_MAX = 100;
const TEXT_MAX = 4000;
const TITLE_MAX = 200;
const PATH_MAX = 500;

/** The schema Claude has to answer with (`claude -p --json-schema`). Quarterstack checks the answer again itself. */
export const REVIEW_REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "findings"],
  properties: {
    summary: { type: "string", description: "Short summary of the review for the pull request page." },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["severity", "text"],
        properties: {
          path: { type: ["string", "null"], description: "File path in the repository, or null for a remark about the whole pull request." },
          line: { type: ["integer", "null"], description: "Line number in the new version of the file, ideally inside a changed hunk." },
          severity: { type: "string", enum: [...FINDING_SEVERITIES], description: "blocker: must be fixed before merging. hint: should be looked at. nit: minor." },
          title: { type: ["string", "null"], description: "A few words." },
          text: { type: "string", description: "What is wrong and what to do about it." },
        },
      },
    },
  },
} as const;

export class InvalidReport extends Error {}

const clean = (s: string) => hideTokens(s.replace(/\u0000/g, "")).trim();

/** Checks Claude's answer. Anything that does not fit throws; nothing is repaired or guessed. */
export function parseReport(input: unknown): ReviewReport {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new InvalidReport("the report is not an object");
  const r = input as Record<string, unknown>;
  if (typeof r.summary !== "string" || clean(r.summary) === "") throw new InvalidReport("the report has no summary");
  if (r.summary.length > SUMMARY_MAX) throw new InvalidReport("the summary is too long");
  if (!Array.isArray(r.findings)) throw new InvalidReport("the report has no list of findings");
  if (r.findings.length > FINDINGS_MAX) throw new InvalidReport(`the report has more than ${FINDINGS_MAX} findings`);
  const findings = r.findings.map((f, i): ReviewFinding => {
    if (typeof f !== "object" || f === null || Array.isArray(f)) throw new InvalidReport(`finding ${i + 1} is not an object`);
    const x = f as Record<string, unknown>;
    if (typeof x.severity !== "string" || !(FINDING_SEVERITIES as readonly string[]).includes(x.severity)) throw new InvalidReport(`finding ${i + 1} has no valid severity`);
    if (typeof x.text !== "string" || clean(x.text) === "") throw new InvalidReport(`finding ${i + 1} has no text`);
    if (x.text.length > TEXT_MAX) throw new InvalidReport(`finding ${i + 1} is too long`);
    const path = x.path === undefined || x.path === null ? null : x.path;
    if (path !== null && (typeof path !== "string" || path.length > PATH_MAX || path.includes("\0"))) throw new InvalidReport(`finding ${i + 1} has an invalid path`);
    const line = x.line === undefined || x.line === null ? null : x.line;
    if (line !== null && (typeof line !== "number" || !Number.isSafeInteger(line) || line < 1)) throw new InvalidReport(`finding ${i + 1} has an invalid line`);
    const title = x.title === undefined || x.title === null ? null : x.title;
    if (title !== null && (typeof title !== "string" || title.length > TITLE_MAX)) throw new InvalidReport(`finding ${i + 1} has an invalid title`);
    return {
      path: path === null ? null : clean(path.replace(/^\.?\//, "")) || null,
      line: path === null ? null : line,
      severity: x.severity as FindingSeverity,
      title: title === null ? null : clean(title) || null,
      text: clean(x.text),
    };
  });
  return { summary: clean(r.summary), findings };
}

// ---- which lines of a diff GitHub accepts comments on ----

export type Commentable = Record<string, [number, number][]>;

/**
 * The lines of the new version of each file that appear in the unified diff (changed and context lines). GitHub only accepts
 * inline comments on those lines; a comment anywhere else rejects the whole review.
 */
export function commentableLines(diff: string): Commentable {
  // No prototype: a file may be called "constructor".
  const out: Commentable = Object.create(null) as Commentable;
  let path: string | null = null;
  let next = 0;
  let remaining = 0; // lines of the hunk still to read (new side)
  let oldRemaining = 0;
  let start = 0;
  let current: [number, number] | null = null;
  const flush = () => {
    if (path && current) (out[path] ??= []).push(current);
    current = null;
  };
  for (const line of diff.split("\n")) {
    if (remaining <= 0 && oldRemaining <= 0) {
      if (line.startsWith("diff --git ")) {
        flush();
        path = null;
        continue;
      }
      if (line.startsWith("+++ ")) {
        const p = line.slice(4).trim();
        path = p === "/dev/null" ? null : p.replace(/^b\//, "").replace(/^"(.*)"$/, "$1");
        continue;
      }
      const h = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (h) {
        flush();
        oldRemaining = h[1] === undefined ? 1 : Number(h[1]);
        remaining = h[3] === undefined ? 1 : Number(h[3]);
        next = Number(h[2]);
        start = next;
        current = null;
        void start;
      }
      continue;
    }
    const c = line[0];
    if (c === "\\") continue; // "\ No newline at end of file"
    if (c === "-") {
      oldRemaining--;
      continue;
    }
    if (c === "+" || c === " " || line === "") {
      if (c === " " || c === "+") {
        if (!current) current = [next, next];
        else current[1] = next;
        next++;
        remaining--;
        if (c === " ") oldRemaining--;
      }
      continue;
    }
  }
  flush();
  // merge touching ranges
  for (const [file, ranges] of Object.entries(out)) {
    ranges.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
      else merged.push([...r]);
    }
    out[file] = merged;
  }
  return out;
}

export const isCommentable = (c: Commentable, path: string, line: number) => (Object.hasOwn(c, path) ? c[path]! : []).some(([a, b]) => line >= a && line <= b);

// ---- posting ----

export interface ReviewPayload {
  event: ReviewEvent;
  body: string;
  comments: { path: string; line: number; side: "RIGHT"; body: string }[];
}

const LABEL: Record<FindingSeverity, string> = { blocker: "Blocker", hint: "Hint", nit: "Nit" };
const MAX_COMMENTS = 50;
const BODY_MAX = 60_000;

const where = (f: ReviewFinding) => (f.path ? `\`${f.path}${f.line ? `:${f.line}` : ""}\`` : "");
const heading = (f: ReviewFinding) => `**${LABEL[f.severity]}${f.title ? `: ${f.title}` : ""}**`;

/**
 * The GitHub review for a report: the summary as text, findings on lines of the diff as inline comments, all other findings
 * listed in the text. COMMENT unless the person asked for changes on blockers; approving is never done.
 */
export function buildReviewPayload(report: ReviewReport, commentable: Commentable, options: { requestChanges: boolean; sha: string; skill: string | null }): ReviewPayload {
  const inline: ReviewPayload["comments"] = [];
  const outside: ReviewFinding[] = [];
  for (const f of report.findings) {
    if (f.path && f.line && isCommentable(commentable, f.path, f.line) && inline.length < MAX_COMMENTS) inline.push({ path: f.path, line: f.line, side: "RIGHT", body: `${heading(f)}\n\n${f.text}` });
    else outside.push(f);
  }
  const blockers = report.findings.filter((f) => f.severity === "blocker").length;
  const lines = [`## Review by Quarterstack (Claude)`, "", report.summary];
  if (outside.length > 0) {
    lines.push("", "### Further findings");
    for (const f of outside) lines.push(`- ${heading(f)}${f.path ? ` ${where(f)}` : ""}: ${f.text.replace(/\n+/g, " ")}`);
  }
  lines.push("", `<sub>${report.findings.length} finding${report.findings.length === 1 ? "" : "s"} (${blockers} blocker${blockers === 1 ? "" : "s"}) · commit ${options.sha.slice(0, 7)}${options.skill ? ` · skill ${options.skill}` : ""}</sub>`);
  let body = lines.join("\n");
  if (body.length > BODY_MAX) body = body.slice(0, BODY_MAX - 20) + "\n\n(shortened)";
  return { event: options.requestChanges && blockers > 0 ? "REQUEST_CHANGES" : "COMMENT", body, comments: inline };
}

/** The report as Markdown, for copying. */
export function reportMarkdown(report: ReviewReport, meta: { repo: string; number: number; sha: string }): string {
  const lines = [`# Review of ${meta.repo}#${meta.number} (${meta.sha.slice(0, 7)})`, "", report.summary];
  if (report.findings.length > 0) lines.push("", "## Findings");
  for (const f of report.findings) lines.push("", `### ${LABEL[f.severity]}${f.title ? `: ${f.title}` : ""}${f.path ? ` (${where(f)})` : ""}`, "", f.text);
  return lines.join("\n") + "\n";
}

// ---- patterns ----

/** `*` stands for any text (also across `/`); everything else is literal. */
export function globMatch(pattern: string, text: string, ignoreCase = false): boolean {
  const p = ignoreCase ? pattern.toLowerCase() : pattern;
  const t = ignoreCase ? text.toLowerCase() : text;
  // No regular expression: one with many wildcards could keep the server busy for minutes.
  let i = 0;
  let j = 0;
  let star = -1;
  let from = 0;
  while (j < t.length) {
    if (p[i] === "*") {
      star = i++;
      from = j;
    } else if (i < p.length && p[i] === t[j]) {
      i++;
      j++;
    } else if (star >= 0) {
      i = star + 1;
      j = ++from;
    } else return false;
  }
  while (p[i] === "*") i++;
  return i === p.length;
}

export const validPattern = (p: string) => /^[A-Za-z0-9._/*+-]{1,200}$/.test(p);
