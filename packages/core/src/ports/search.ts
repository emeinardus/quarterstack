// SPDX-License-Identifier: AGPL-3.0-only
import type { ProjectId, UserId } from "../domain/ids";

export const SEARCH_KINDS = ["project", "task", "note", "bookmark", "inbox", "skill"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export interface SearchDocument {
  kind: SearchKind;
  id: string;
  title: string;
  body: string;
  /** For tasks: lets the index drop a project's tasks when the project is deleted. */
  projectId?: ProjectId | null;
}

export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  /** A short excerpt around the first match, plain text. */
  snippet: string;
}

/**
 * Full-text search over everything a person owns. The built-in implementation works on SQLite and
 * PostgreSQL alike; a dedicated engine (Meilisearch, OpenSearch, ...) can replace it behind this port.
 * An index only ever returns documents of the given owner.
 */
export interface SearchIndex {
  upsert(owner: UserId, doc: SearchDocument): Promise<void>;
  remove(owner: UserId, kind: SearchKind, id: string): Promise<void>;
  removeTasksOfProject(owner: UserId, projectId: ProjectId): Promise<void>;
  search(owner: UserId, terms: string[], options: { kinds?: SearchKind[]; limit: number }): Promise<SearchHit[]>;
}

/** Only this much of a document's body is searchable. */
export const MAX_INDEXED_BODY = 20_000;

/** Splits a query into lowercase terms; every term has to match. Empty and over-long terms are dropped. */
export function searchTerms(query: string): string[] {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && t.length <= 64);
  return [...new Set(terms)].slice(0, 8);
}

/** ~140 characters of plain text around the first term found in the body. */
export function snippet(body: string, terms: string[], width = 140): string {
  const plain = body.replace(/[#>*_`~\[\]()!|-]+/g, " ").replace(/\s+/g, " ").trim();
  if (plain.length <= width) return plain;
  const lower = plain.toLowerCase();
  let at = -1;
  for (const t of terms) {
    const i = lower.indexOf(t);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  const start = Math.max(0, (at < 0 ? 0 : at) - Math.floor(width / 3));
  const cut = plain.slice(start, start + width).trim();
  return `${start > 0 ? "…" : ""}${cut}${start + width < plain.length ? "…" : ""}`;
}
