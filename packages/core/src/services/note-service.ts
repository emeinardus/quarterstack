// SPDX-License-Identifier: AGPL-3.0-only
import { ulid, type NoteId, type ProjectId, type UserId } from "../domain/ids";
import type { Note } from "../domain/note";
import { notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { NoteFilter, NoteRepository, Page, ProjectRepository } from "../ports/repositories";
import { MAX_INDEXED_BODY, type SearchIndex } from "../ports/search";
import { text } from "./validation";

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
      createdAt: now,
      updatedAt: now,
    };
    await this.notes.save(note);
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
    await this.notes.save(updated);
    await this.reindex(updated);
    return updated;
  }

  async get(owner: UserId, id: NoteId): Promise<Note> {
    const n = await this.notes.findById(owner, id);
    if (!n) throw notFound("note");
    return n;
  }

  list(owner: UserId, filter: NoteFilter = {}, limit = 50, cursor?: string | null): Promise<Page<Note>> {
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
