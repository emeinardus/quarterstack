// SPDX-License-Identifier: AGPL-3.0-only
import type { Bookmark } from "../domain/bookmark";
import { ulid, type BookmarkId, type UserId } from "../domain/ids";
import { DomainError, invalid, notFound } from "../errors";
import type { Clock, PageFetcher } from "../ports/infrastructure";
import type { BookmarkRepository, Page } from "../ports/repositories";
import { MAX_INDEXED_BODY, type SearchIndex } from "../ports/search";
import { text } from "./validation";

export interface BookmarkInput {
  url: string;
  title?: string | null;
  description?: string | null;
}

/** Fetchers throw errors whose message starts with "fetch:" and is safe to show; anything else becomes a generic one. */
export function safeFetchError(err: unknown): string {
  const m = err instanceof Error ? err.message : "";
  return m.startsWith("fetch:") ? m.slice(6).trim().slice(0, 200) : "the page could not be read";
}

/** One web address, once: no fragment, no sign-in data, http or https only. */
export function normalizeUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw invalid("url", "must be a web address like https://example.org/page");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw invalid("url", "only http and https addresses are allowed");
  if (u.username || u.password) throw invalid("url", "the address must not contain a user name or password");
  u.hash = "";
  const href = u.href;
  if (href.length > 2000) throw invalid("url", "the address must be at most 2000 characters");
  return href;
}

export class BookmarkService {
  constructor(
    private readonly bookmarks: BookmarkRepository,
    private readonly clock: Clock,
    private readonly fetcher?: PageFetcher | null,
    private readonly index?: SearchIndex,
  ) {}

  async create(owner: UserId, input: BookmarkInput): Promise<Bookmark> {
    const url = normalizeUrl(input.url);
    text("title", input.title, 300);
    text("description", input.description, 2000);
    if (await this.bookmarks.findByUrl(owner, url)) throw new DomainError("conflict", "this address is already saved");
    const now = this.clock.now();
    const b: Bookmark = {
      id: ulid(now.getTime()) as BookmarkId,
      ownerId: owner,
      url,
      title: input.title?.trim() || new URL(url).hostname,
      description: input.description?.trim() || null,
      fetchedAt: null,
      fetchError: null,
      createdAt: now,
      updatedAt: now,
    };
    // A person's own words win over what the page says about itself.
    if (this.fetcher && (!input.title?.trim() || !input.description?.trim())) await this.read(b, !input.title?.trim(), !input.description?.trim());
    await this.bookmarks.save(b);
    await this.reindex(b);
    return b;
  }

  async get(owner: UserId, id: BookmarkId): Promise<Bookmark> {
    const b = await this.bookmarks.findById(owner, id);
    if (!b) throw notFound("bookmark");
    return b;
  }

  list(owner: UserId, limit = 50, cursor?: string | null): Promise<Page<Bookmark>> {
    return this.bookmarks.list(owner, { limit: Math.min(Math.max(limit, 1), 200), cursor });
  }

  async update(owner: UserId, id: BookmarkId, input: { title?: string; description?: string | null }): Promise<Bookmark> {
    const b = await this.get(owner, id);
    text("title", input.title, 300, input.title !== undefined);
    text("description", input.description, 2000);
    const updated = { ...b, ...(input.title !== undefined && { title: input.title.trim() }), ...(input.description !== undefined && { description: input.description?.trim() || null }), updatedAt: this.clock.now() };
    await this.bookmarks.save(updated);
    await this.reindex(updated);
    return updated;
  }

  /** Reads the page again and replaces title and description with what it says now. */
  async refresh(owner: UserId, id: BookmarkId): Promise<Bookmark> {
    const b = await this.get(owner, id);
    if (!this.fetcher) throw new DomainError("conflict", "reading web pages is switched off on this instance");
    b.updatedAt = this.clock.now();
    await this.read(b, true, true);
    await this.bookmarks.save(b);
    await this.reindex(b);
    return b;
  }

  async delete(owner: UserId, id: BookmarkId): Promise<void> {
    await this.get(owner, id);
    await this.bookmarks.delete(owner, id);
    await this.index?.remove(owner, "bookmark", id);
  }

  private async read(b: Bookmark, replaceTitle: boolean, replaceDescription: boolean) {
    try {
      const meta = await this.fetcher!.fetchMetadata(b.url);
      if (replaceTitle && meta.title) b.title = meta.title.slice(0, 300);
      if (replaceDescription && meta.description) b.description = meta.description.slice(0, 2000);
      b.fetchedAt = this.clock.now();
      b.fetchError = null;
    } catch (err) {
      b.fetchError = safeFetchError(err);
    }
  }

  private reindex(b: Bookmark) {
    return this.index?.upsert(b.ownerId, { kind: "bookmark", id: b.id, title: b.title, body: `${b.url}\n${b.description ?? ""}`.slice(0, MAX_INDEXED_BODY) });
  }
}
