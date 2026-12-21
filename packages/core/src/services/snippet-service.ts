// SPDX-License-Identifier: AGPL-3.0-only
import { ulid, type ProjectId, type SnippetId, type UserId } from "../domain/ids";
import type { Snippet } from "../domain/snippet";
import { invalid, notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { ProjectRepository, SnippetRepository } from "../ports/repositories";
import { text } from "./validation";

export interface SnippetInput {
  title: string;
  command: string;
  projectId?: string | null;
}

export class SnippetService {
  constructor(
    private readonly snippets: SnippetRepository,
    private readonly projects: ProjectRepository,
    private readonly clock: Clock,
  ) {}

  async list(owner: UserId): Promise<{ items: Snippet[] }> {
    return { items: await this.snippets.list(owner, 500) };
  }

  async create(owner: UserId, input: SnippetInput): Promise<Snippet> {
    const now = this.clock.now();
    const snippet: Snippet = { id: ulid(now.getTime()) as SnippetId, ownerId: owner, ...(await this.checked(owner, input)), createdAt: now, updatedAt: now };
    await this.snippets.save(snippet);
    return snippet;
  }

  async update(owner: UserId, id: SnippetId, input: SnippetInput): Promise<Snippet> {
    const before = await this.get(owner, id);
    const snippet = { ...before, ...(await this.checked(owner, input)), updatedAt: this.clock.now() };
    await this.snippets.save(snippet);
    return snippet;
  }

  async delete(owner: UserId, id: SnippetId): Promise<void> {
    await this.get(owner, id);
    await this.snippets.delete(owner, id);
  }

  private async get(owner: UserId, id: SnippetId) {
    const snippet = await this.snippets.findById(owner, id);
    if (!snippet) throw notFound("snippet");
    return snippet;
  }

  private async checked(owner: UserId, input: SnippetInput) {
    text("title", input.title, 200, true);
    text("command", input.command, 10_000, true);
    const projectId = (input.projectId || null) as ProjectId | null;
    if (projectId && !(await this.projects.findById(owner, projectId))) throw invalid("projectId", "unknown project");
    return { title: input.title.trim(), command: input.command, projectId };
  }
}
