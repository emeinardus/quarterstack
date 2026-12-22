// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import { parse as parseYaml } from "yaml";
import type { SkillFile } from "../domain/skill";

export const SKILL_FILE = "SKILL.md";
export const MAX_SKILL_FILE_BYTES = 1_048_576;
export const MAX_SKILL_BYTES = 8_388_608;
export const MAX_SKILL_FILES = 100;
export const MAX_SKILL_VERSIONS = 50;
const MAX_PATH = 200;
const MAX_SEGMENT = 100;
const MAX_DEPTH = 8;

export interface SkillIssue {
  level: "error" | "warning";
  code: string;
  message: string;
  path?: string;
}

export const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

/** Names of operating-system leftovers that archives carry along; they are dropped, never stored. */
export function isArchiveJunk(path: string): boolean {
  const parts = path.split("/");
  return parts.includes("__MACOSX") || parts.some((p) => p === ".DS_Store" || p === "Thumbs.db" || p.startsWith("._"));
}

/**
 * Whether a path may be a file of a skill folder. Returns the reason in words when it may not.
 * Only relative, forward-slash paths without dots, hidden names or characters that break on Windows.
 */
export function skillPathProblem(path: string): string | null {
  if (path.length === 0) return "the path is empty";
  if (path.length > MAX_PATH) return `the path is longer than ${MAX_PATH} characters`;
  if (path.startsWith("/")) return "the path must be relative";
  if (path.includes("\\")) return "use / and not \\ in paths";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(path)) return "the path contains control characters";
  if (/[<>:"|?*]/.test(path)) return 'the path contains one of < > : " | ? *';
  if (path !== path.normalize("NFC")) return "the path is not in Unicode normal form (NFC)";
  const segments = path.split("/");
  if (segments.length > MAX_DEPTH) return `folders are nested deeper than ${MAX_DEPTH} levels`;
  for (const s of segments) {
    if (s === "") return "the path contains an empty part";
    if (s === "." || s === "..") return "the path contains . or ..";
    if (s.startsWith(".")) return "names starting with a dot are not allowed";
    if (s.length > MAX_SEGMENT) return `a name is longer than ${MAX_SEGMENT} characters`;
    if (s.endsWith(" ")) return "a name ends with a space";
  }
  return null;
}

export interface Frontmatter {
  data: Record<string, unknown>;
  /** The Markdown after the frontmatter. */
  body: string;
}

/** Reads the YAML block between the first two `---` lines of SKILL.md. Returns the reason when there is none or it is broken. */
export function parseFrontmatter(content: string): Frontmatter | { problem: string } {
  const text = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.startsWith("---\n")) return { problem: "SKILL.md must start with a line of three dashes (---) that opens the front matter" };
  const end = text.indexOf("\n---", 3);
  if (end === -1) return { problem: "the front matter in SKILL.md is not closed with a line of three dashes (---)" };
  const after = text.slice(end + 4);
  if (after.length > 0 && !after.startsWith("\n")) return { problem: "the closing --- must be on a line of its own" };
  let data: unknown;
  try {
    data = parseYaml(text.slice(4, end + 1), { maxAliasCount: 10 });
  } catch (e) {
    return { problem: `the front matter is not valid YAML: ${e instanceof Error ? e.message.split("\n")[0] : "error"}` };
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) return { problem: "the front matter must be a list of keys and values" };
  return { data: data as Record<string, unknown>, body: after.slice(1) };
}

const NAME = /^[a-z0-9-]+$/;
const RESERVED = ["anthropic", "claude"];

/** The rules a skill's name and description have to follow. */
export function nameProblem(name: unknown): string | null {
  if (typeof name !== "string" || name.length === 0) return "name is missing";
  if (name.length > 64) return "name is longer than 64 characters";
  if (!NAME.test(name)) return "name may only contain lower-case letters a-z, digits and hyphens";
  if (RESERVED.some((r) => name.includes(r))) return `name must not contain "${RESERVED.join('" or "')}"`;
  return null;
}

export function descriptionProblem(description: unknown): string | null {
  if (typeof description !== "string" || description.trim().length === 0) return "description is missing or empty";
  if (description.length > 1024) return "description is longer than 1024 characters";
  if (/<\/?[a-zA-Z][^>]*>/.test(description)) return "description must not contain XML or HTML tags";
  return null;
}

const decoded = (path: string): string => {
  try {
    return decodeURI(path);
  } catch {
    return path; // a stray % is part of the name
  }
};

/**
 * The targets of `[text](target "title")` in one line. A single pass instead of a regular expression, whose time would
 * grow with the square of the line's length.
 */
function targetsIn(line: string): string[] {
  const out: string[] = [];
  const space = (c: string | undefined) => c !== undefined && /\s/.test(c);
  let open = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "[") open = true;
    if (line[i] !== "]") continue;
    const label = open;
    open = false;
    if (!label || line[i + 1] !== "(") continue;
    let j = i + 2;
    while (space(line[j])) j++;
    if (line[j] === "<") j++;
    const start = j;
    while (j < line.length && !/[)\s>[]/.test(line[j]!)) j++;
    const target = line.slice(start, j);
    if (line[j] === ">") j++;
    const gap = j;
    while (space(line[j])) j++;
    if (j > gap && line[j] === '"') {
      const end = line.indexOf('"', j + 1);
      if (end === -1) continue;
      j = end + 1;
      while (space(line[j])) j++;
    }
    if (target && line[j] === ")") {
      out.push(target);
      i = j;
    }
  }
  return out;
}

/** Relative targets of Markdown links outside code, without anchors and queries. */
export function linkedPaths(body: string): string[] {
  const out = new Set<string>();
  let fenced = false;
  for (const line of body.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const bare = line.replace(/`[^`]*`/g, "");
    for (const target of targetsIn(bare)) {
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target) || target.startsWith("#") || target.startsWith("//")) continue;
      const clean = decoded(target.split("#")[0]!.split("?")[0]!).replace(/^\.\//, "");
      if (clean) out.add(clean);
    }
  }
  return [...out];
}

export interface SkillCheck {
  name: string | null;
  description: string | null;
  issues: SkillIssue[];
}

const UTF8 = new TextDecoder("utf-8", { fatal: true });

/** The text of a file if it is UTF-8 without NUL bytes; otherwise null (binary). */
export function textOf(data: Uint8Array): string | null {
  if (data.includes(0)) return null;
  try {
    return UTF8.decode(data);
  } catch {
    return null;
  }
}

/** Checks a whole skill folder. Errors stop a save; warnings are only reported. */
export function checkSkill(files: SkillFile[]): SkillCheck {
  const issues: SkillIssue[] = [];
  const err = (code: string, message: string, path?: string) => issues.push({ level: "error", code, message, path });
  const seen = new Map<string, string>();
  let total = 0;
  if (files.length > MAX_SKILL_FILES) err("too_many_files", `a skill may have at most ${MAX_SKILL_FILES} files`);
  for (const f of files) {
    const problem = skillPathProblem(f.path);
    if (problem) err("bad_path", problem, f.path);
    const key = f.path.toLowerCase();
    if (seen.has(key)) err("duplicate_path", `two files differ only in upper/lower case or are the same: ${seen.get(key)} and ${f.path}`, f.path);
    seen.set(key, f.path);
    if (f.data.length > MAX_SKILL_FILE_BYTES) err("file_too_large", `a file may be at most ${MAX_SKILL_FILE_BYTES / 1_048_576} MiB`, f.path);
    total += f.data.length;
  }
  if (total > MAX_SKILL_BYTES) err("skill_too_large", `a skill may be at most ${MAX_SKILL_BYTES / 1_048_576} MiB in total`);

  const main = files.find((f) => f.path === SKILL_FILE);
  if (!main) {
    const near = files.find((f) => f.path.toLowerCase() === SKILL_FILE.toLowerCase());
    err("no_skill_md", near ? `the file must be called exactly ${SKILL_FILE} (found ${near.path})` : `the folder needs a file ${SKILL_FILE} at its top level`);
    return { name: null, description: null, issues };
  }
  const content = textOf(main.data);
  if (content === null) {
    err("skill_md_not_text", `${SKILL_FILE} must be a UTF-8 text file`, SKILL_FILE);
    return { name: null, description: null, issues };
  }
  const fm = parseFrontmatter(content);
  if ("problem" in fm) {
    err("front_matter", fm.problem, SKILL_FILE);
    return { name: null, description: null, issues };
  }
  const name = typeof fm.data.name === "string" ? fm.data.name : null;
  const description = typeof fm.data.description === "string" ? fm.data.description.trim() : null;
  const np = nameProblem(fm.data.name);
  if (np) err("name", np, SKILL_FILE);
  const dp = descriptionProblem(fm.data.description);
  if (dp) err("description", dp, SKILL_FILE);

  const have = new Set(files.map((f) => f.path));
  for (const target of linkedPaths(fm.body)) {
    if (!have.has(target)) issues.push({ level: "warning", code: "missing_link", message: `SKILL.md links to ${target}, which is not in the folder`, path: target });
  }
  return { name: np ? null : name, description: dp ? null : description, issues };
}

/** A starting SKILL.md for a new skill. */
export function skillTemplate(name: string, description: string): string {
  return `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n# ${name}\n\nDescribe here what Claude should do when this skill applies.\n`;
}

/** Replaces the name in the front matter and leaves everything else of the file as it is. */
export function renameInSkillMd(content: string, newName: string): string | null {
  const text = content.replace(/^\uFEFF/, "");
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  if (lines[0] !== "---") return null;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === "---") return null;
    if (/^name\s*:/.test(lines[i]!)) {
      lines[i] = `name: ${newName}`;
      return lines.join(nl);
    }
  }
  return null;
}

export interface DiffLine {
  t: "same" | "add" | "del";
  line: string;
}

const DIFF_LIMIT = 2000;

/** A line-by-line comparison. Equal ends are kept as they are; very different long texts become one block of removals and additions. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const out: DiffLine[] = a.slice(0, start).map((line) => ({ t: "same", line }));
  const x = a.slice(start, endA);
  const y = b.slice(start, endB);
  if (x.length > DIFF_LIMIT || y.length > DIFF_LIMIT) {
    out.push(...x.map((line): DiffLine => ({ t: "del", line })), ...y.map((line): DiffLine => ({ t: "add", line })));
  } else {
    // Longest common subsequence of the differing middle.
    const w = y.length + 1;
    const dp = new Uint16Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) dp[i * w + j] = x[i] === y[j] ? dp[(i + 1) * w + j + 1]! + 1 : Math.max(dp[(i + 1) * w + j]!, dp[i * w + j + 1]!);
    }
    let i = 0;
    let j = 0;
    while (i < x.length && j < y.length) {
      if (x[i] === y[j]) out.push({ t: "same", line: x[i++]! }), j++;
      else if (dp[(i + 1) * w + j]! >= dp[i * w + j + 1]!) out.push({ t: "del", line: x[i++]! });
      else out.push({ t: "add", line: y[j++]! });
    }
    while (i < x.length) out.push({ t: "del", line: x[i++]! });
    while (j < y.length) out.push({ t: "add", line: y[j++]! });
  }
  out.push(...a.slice(endA).map((line): DiffLine => ({ t: "same", line })));
  return out;
}
