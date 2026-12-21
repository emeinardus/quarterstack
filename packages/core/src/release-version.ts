// SPDX-License-Identifier: AGPL-3.0-only
import type { VersionSuggestion } from "./domain/release";

const SEMVER = /^(v?)(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const HEADER = /^([A-Za-z]+)(\([^)\r\n]*\))?(!)?:\s/;
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE(\(.*\))?:/m;

export interface ParsedVersion {
  prefix: string;
  major: number;
  minor: number;
  patch: number;
}

export function parseVersion(tag: string): ParsedVersion | null {
  const m = SEMVER.exec(tag.trim());
  if (!m) return null;
  const [major, minor, patch] = [Number(m[2]), Number(m[3]), Number(m[4])];
  if (![major, minor, patch].every(Number.isSafeInteger)) return null;
  return { prefix: m[1] ?? "", major, minor, patch };
}

/** What a commit message asks for, by the Conventional Commits rules. Anything else counts as a patch. */
export function classifyCommit(message: string): "major" | "minor" | "patch" {
  const subject = message.split("\n", 1)[0] ?? "";
  const header = HEADER.exec(subject);
  if (header?.[3] === "!" || BREAKING_FOOTER.test(message)) return "major";
  if (header?.[1]?.toLowerCase() === "feat") return "minor";
  return "patch";
}

/** The next version after `lastTag` for these commits: breaking → major, feat → minor, anything else → patch. */
export function suggestVersion(lastTag: string | null, messages: string[]): VersionSuggestion {
  const counts = { major: 0, minor: 0, patch: 0 };
  for (const m of messages) counts[classifyCommit(m)]++;
  if (messages.length === 0) return { version: null, bump: "none", counts, reason: "no_commits" };
  if (lastTag === null) return { version: "v0.1.0", bump: "initial", counts, reason: null };
  const last = parseVersion(lastTag);
  if (!last) return { version: null, bump: "none", counts, reason: "tag_not_a_version" };
  const bump = counts.major ? "major" : counts.minor ? "minor" : "patch";
  const next =
    bump === "major" ? [last.major + 1, 0, 0] : bump === "minor" ? [last.major, last.minor + 1, 0] : [last.major, last.minor, last.patch + 1];
  return { version: `${last.prefix}${next.join(".")}`, bump, counts, reason: null };
}
