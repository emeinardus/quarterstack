// SPDX-License-Identifier: AGPL-3.0-only
import { ulid, type NoteId, type ProjectId, type UserId } from "../domain/ids";
import type { Note } from "../domain/note";
import { notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { NoteFilter, NoteRepository, Page, ProjectRepository } from "../ports/repositories";
import { MAX_INDEXED_BODY, type SearchIndex } from "../ports/search";
import { extractLinks, extractTags, renameLinks, titleKey } from "./note-links";
import { isoDate, text } from "./validation";

export interface NoteInput {
  title: string;
  body?: string;
  projectId?: ProjectId | null;
}

export const MAX_NOTE_BODY = 200_000;

export class NoteService {
  constructor(
    private readonly notes: NoteRepository,
    private readonly projects: ProjectRepository,
    private readonly clock: Clock,
    private readonly index?: SearchIndex,
  ) {}

  async create(owner: UserId, input: NoteInput): Promise<Note> {
    validate(input, true);
    if (input.projectId) await this.requireProject(owner, input.projectId);
    const now = this.clock.now();
    const note: Note = {
      id: ulid(now.getTime()) as NoteId,
      ownerId: owner,
      projectId: input.projectId ?? null,
      title: input.title.trim(),
      body: input.body ?? "",
      tags: [],
      dailyDate: null,
      createdAt: now,
      updatedAt: now,
    };
    return this.store(note);
  }

  /** The note of one day. It is made the first time it is asked for. */
  async daily(owner: UserId, date: string): Promise<Note> {
    isoDate("date", date);
    const existing = await this.notes.findDaily(owner, date);
    if (existing) return existing;
    const now = this.clock.now();
    return this.store({ id: ulid(now.getTime()) as NoteId, ownerId: owner, projectId: null, title: date, body: "", tags: [], dailyDate: date, createdAt: now, updatedAt: now });
  }

  /** Where a note points and who points at it. Links go to the oldest note with that title. */
  async links(owner: UserId, id: NoteId) {
    const note = await this.get(owner, id);
    const outgoing = await Promise.all(
      (await this.notes.linksFrom(owner, id)).map(async (l) => ({ title: l.title, noteId: (await this.notes.findByTitleKey(owner, l.key))?.id ?? null })),
    );
    const backlinks = (await this.notes.linksTo(owner, titleKey(note.title), 100)).filter((n) => n.id !== id).map((n) => ({ id: n.id, title: n.title }));
    return { outgoing, backlinks };
  }

  async findByTitle(owner: UserId, title: string): Promise<Note> {
    const n = await this.notes.findByTitleKey(owner, titleKey(title));
    if (!n) throw notFound("note");
    return n;
  }

  tags(owner: UserId) {
    return this.notes.tags(owner);
  }

  /** Saves a note, remembers its links and tags and updates the search index. */
  private async store(note: Note): Promise<Note> {
    note.tags = extractTags(note.body);
    await this.notes.save(note);
    await this.notes.setDerived(note.ownerId, note.id, { links: extractLinks(note.body), tags: note.tags });
    await this.reindex(note);
    return note;
  }

  async update(owner: UserId, id: NoteId, input: Partial<NoteInput>): Promise<Note> {
    const existing = await this.get(owner, id);
    validate(input, false);
    if (input.projectId && input.projectId !== existing.projectId) await this.requireProject(owner, input.projectId);
    const updated: Note = {
      ...existing,
      ...(input.title !== undefined && { title: input.title.trim() }),
      ...(input.body !== undefined && { body: input.body }),
      ...(input.projectId !== undefined && { projectId: input.projectId }),
      updatedAt: this.clock.now(),
    };
    await this.store(updated);
    const oldKey = titleKey(existing.title);
    if (titleKey(updated.title) !== oldKey && !existing.dailyDate) await this.followRename(owner, existing, updated);
    return updated;
  }

  /** Renaming a note points the links in other notes at the new title, unless another note still has the old one. */
  private async followRename(owner: UserId, before: Note, after: Note) {
    const key = titleKey(before.title);
    if ((await this.notes.countByTitleKey(owner, key)) > 0) return;
    for (const n of await this.notes.linksTo(owner, key, 500)) {
      if (n.id === after.id) continue;
      const body = renameLinks(n.body, before.title, after.title);
      if (body !== n.body) await this.store({ ...n, body, updatedAt: this.clock.now() });
    }
  }

  async get(owner: UserId, id: NoteId): Promise<Note> {
    const n = await this.notes.findById(owner, id);
    if (!n) throw notFound("note");
    return n;
  }

  list(owner: UserId, filter: NoteFilter = {}, limit = 50, cursor?: string | null): Promise<Page<Note>> {
    if (filter.tag) filter = { ...filter, tag: filter.tag.replace(/^#/, "").toLowerCase() };
    return this.notes.list(owner, filter, { limit: Math.min(Math.max(limit, 1), 200), cursor });
  }

  async delete(owner: UserId, id: NoteId): Promise<void> {
    await this.get(owner, id);
    await this.notes.delete(owner, id);
    await this.index?.remove(owner, "note", id);
  }

  private async requireProject(owner: UserId, id: ProjectId) {
    if (!(await this.projects.findById(owner, id))) throw notFound("project");
  }

  private reindex(n: Note) {
    return this.index?.upsert(n.ownerId, { kind: "note", id: n.id, title: n.title, body: n.body.slice(0, MAX_INDEXED_BODY) });
  }
}

function validate(input: Partial<NoteInput>, creating: boolean) {
  text("title", input.title, 200, creating || input.title !== undefined);
  text("body", input.body, MAX_NOTE_BODY);
}
