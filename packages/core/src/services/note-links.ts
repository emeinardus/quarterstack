// SPDX-License-Identifier: AGPL-3.0-only

export const MAX_LINKS_PER_NOTE = 200;
export const MAX_TAGS_PER_NOTE = 50;

/** Case-insensitive key for note titles and link targets. */
export const titleKey = (title: string): string => title.trim().replace(/\s+/g, " ").toLowerCase();

/** Code (fenced blocks and inline spans) never counts as links or tags. */
function withoutCode(markdown: string): string {
  return markdown.replace(/^```[\s\S]*?^```/gm, " ").replace(/`[^`\n]*`/g, " ");
}

export interface NoteLink {
  /** The title as written. */
  title: string;
  key: string;
}

/** `[[Title]]` and `[[Title|shown text]]`. Each target once, in order of appearance. */
export function extractLinks(markdown: string): NoteLink[] {
  const seen = new Map<string, NoteLink>();
  for (const m of withoutCode(markdown).matchAll(/\[\[([^\[\]\n|]{1,200})(?:\|[^\[\]\n]*)?\]\]/g)) {
    const title = m[1]!.trim().replace(/\s+/g, " ");
    const key = titleKey(title);
    if (key && !seen.has(key)) seen.set(key, { title, key });
    if (seen.size >= MAX_LINKS_PER_NOTE) break;
  }
  return [...seen.values()];
}

/** `#tag` at the start of a word. "# Heading", "page#section" and "#123" are not tags. Lower case, once each. */
export function extractTags(markdown: string): string[] {
  const tags = new Set<string>();
  for (const m of withoutCode(markdown).matchAll(/(^|[\s(\[{>,;])#([\p{L}_][\p{L}\p{N}_/-]{0,39})(?![\p{L}\p{N}_/-])/gmu)) {
    tags.add(m[2]!.toLowerCase());
    if (tags.size >= MAX_TAGS_PER_NOTE) break;
  }
  return [...tags];
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Points every `[[old]]` (any case, spacing, with or without shown text) at the new title. */
export function renameLinks(markdown: string, oldTitle: string, newTitle: string): string {
  const words = titleKey(oldTitle).split(" ").map(escapeRegExp).join("\\s+");
  const re = new RegExp(`\\[\\[\\s*${words}\\s*(\\|[^\\[\\]\\n]*)?\\]\\]`, "giu");
  // Code stays untouched: only text outside fenced blocks and inline spans is rewritten.
  return markdown
    .split(/(^```[\s\S]*?^```|`[^`\n]*`)/gm)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(re, (_m, alias: string | undefined) => `[[${newTitle}${alias ?? ""}]]`)))
    .join("");
}
