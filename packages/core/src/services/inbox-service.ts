// SPDX-License-Identifier: AGPL-3.0-only
import { INBOX_KINDS, type InboxItem, type InboxKind, type InboxOutcome } from "../domain/inbox";
import { ulid, type InboxItemId, type ProjectId, type UserId } from "../domain/ids";
import { invalid, notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { InboxRepository } from "../ports/repositories";
import type { SearchIndex } from "../ports/search";
import type { BookmarkService } from "./bookmark-service";
import { normalizeUrl } from "./bookmark-service";
import type { NoteService } from "./note-service";
import type { TaskService } from "./task-service";
import { text } from "./validation";

export const MAX_INBOX_TEXT = 10_000;

export interface CaptureInput {
  text: string;
  kind?: InboxKind;
  url?: string | null;
}

/** First line of a text, without Markdown marks, as a title. */
export function titleFrom(value: string, max: number): string {
  const line = value.split("\n").map((l) => l.replace(/^[#>*\-\s]+/, "").trim()).find((l) => l) ?? "";
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** Quick capture: everything lands here first and gets sorted later. */
export class InboxService {
  constructor(
    private readonly inbox: InboxRepository,
    private readonly notes: NoteService,
    private readonly tasks: TaskService,
    private readonly bookmarks: BookmarkService,
    private readonly clock: Clock,
    private readonly index?: SearchIndex,
  ) {}

  async capture(owner: UserId, input: CaptureInput): Promise<InboxItem> {
    const value = (input.text ?? "").trim();
    if (!value) throw invalid("text", "text is required");
    text("text", value, MAX_INBOX_TEXT);
    if (input.kind !== undefined && !INBOX_KINDS.includes(input.kind)) throw invalid("kind", "use thought, link or snippet");
    // A single web address is a link, whatever it was called.
    const onlyUrl = /^https?:\/\/\S+$/i.test(value) ? value : null;
    let url: string | null = null;
    let kind: InboxKind = input.kind ?? (onlyUrl ? "link" : "thought");
    if (input.url || onlyUrl) {
      url = normalizeUrl(input.url ?? onlyUrl!);
      if (!input.kind) kind = "link";
    } else if (kind === "link") {
      throw invalid("url", "a link needs a web address");
    }
    const now = this.clock.now();
    const item: InboxItem = { id: ulid(now.getTime()) as InboxItemId, ownerId: owner, kind, text: value, url, createdAt: now, handledAt: null, handledAs: null, targetId: null };
    await this.inbox.insert(item);
    await this.index?.upsert(owner, { kind: "inbox", id: item.id, title: titleFrom(value, 120) || url || "", body: `${value}\n${url ?? ""}` });
    return item;
  }

  async list(owner: UserId, open = true, limit = 100) {
    return { items: await this.inbox.list(owner, { open }, Math.min(Math.max(limit, 1), 200)), open: await this.inbox.countOpen(owner) };
  }

  async toNote(owner: UserId, id: InboxItemId, input: { title?: string; projectId?: ProjectId | null } = {}) {
    const item = await this.openItem(owner, id);
    const note = await this.notes.create(owner, { title: input.title?.trim() || titleFrom(item.text, 80) || "Notiz", body: item.text, projectId: input.projectId ?? null });
    await this.done(owner, item, "note", note.id);
    return note;
  }

  async toTask(owner: UserId, id: InboxItemId, input: { projectId: ProjectId; title?: string }) {
    const item = await this.openItem(owner, id);
    const title = input.title?.trim() || titleFrom(item.text, 200) || item.url || "Aufgabe";
    const body = item.text.trim();
    const task = await this.tasks.create(owner, { projectId: input.projectId, title, description: body !== title ? body.slice(0, 5000) : null });
    await this.done(owner, item, "task", task.id);
    return task;
  }

  async toBookmark(owner: UserId, id: InboxItemId) {
    const item = await this.openItem(owner, id);
    if (!item.url) throw invalid("url", "only entries with a web address can become bookmarks");
    const bookmark = await this.bookmarks.create(owner, { url: item.url });
    await this.done(owner, item, "bookmark", bookmark.id);
    return bookmark;
  }

  async archive(owner: UserId, id: InboxItemId) {
    await this.done(owner, await this.openItem(owner, id), "archived", null);
  }

  async delete(owner: UserId, id: InboxItemId) {
    if (!(await this.inbox.findById(owner, id))) throw notFound("inbox entry");
    await this.inbox.delete(owner, id);
    await this.index?.remove(owner, "inbox", id);
  }

  private async openItem(owner: UserId, id: InboxItemId): Promise<InboxItem> {
    const item = await this.inbox.findById(owner, id);
    if (!item) throw notFound("inbox entry");
    if (item.handledAt) throw invalid("id", "this entry was already sorted");
    return item;
  }

  /** Handled entries leave the search: what they became is searchable instead. */
  private async done(owner: UserId, item: InboxItem, outcome: InboxOutcome, targetId: string | null) {
    await this.inbox.markHandled(owner, item.id, outcome, targetId, this.clock.now());
    await this.index?.remove(owner, "inbox", item.id);
  }
}
