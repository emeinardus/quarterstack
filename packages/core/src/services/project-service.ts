// SPDX-License-Identifier: AGPL-3.0-only
import type { AreaId } from "../domain/area";
import { ulid, type ProjectId, type UserId } from "../domain/ids";
import { PROJECT_STATUSES, type Project, type ProjectStatus } from "../domain/project";
import { invalid, notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { AreaRepository, Page, ProjectFilter, ProjectRepository } from "../ports/repositories";
import { MAX_INDEXED_BODY, type SearchIndex } from "../ports/search";

export interface ProjectInput {
  name: string;
  areaId?: AreaId | null;
  description?: string | null;
  status?: ProjectStatus;
  startDate?: string | null;
  targetDate?: string | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ProjectService {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly clock: Clock,
    private readonly areas: Pick<AreaRepository, "findById">,
    private readonly index?: SearchIndex,
  ) {}

  async create(owner: UserId, input: ProjectInput): Promise<Project> {
    validate(input, true);
    await this.checkArea(owner, input.areaId);
    const now = this.clock.now();
    const project: Project = {
      id: ulid(now.getTime()) as ProjectId,
      ownerId: owner,
      areaId: input.areaId ?? null,
      name: input.name.trim(),
      description: input.description ?? null,
      status: input.status ?? "active",
      startDate: input.startDate ?? null,
      targetDate: input.targetDate ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await this.projects.save(project);
    await this.reindex(project);
    return project;
  }

  async update(owner: UserId, id: ProjectId, input: Partial<ProjectInput>): Promise<Project> {
    const existing = await this.get(owner, id);
    validate(input, false);
    await this.checkArea(owner, input.areaId);
    const updated: Project = {
      ...existing,
      ...(input.name !== undefined && { name: input.name.trim() }),
      ...(input.areaId !== undefined && { areaId: input.areaId }),
      ...(input.description !== undefined && { description: input.description }),
      ...(input.status !== undefined && { status: input.status }),
      ...(input.startDate !== undefined && { startDate: input.startDate }),
      ...(input.targetDate !== undefined && { targetDate: input.targetDate }),
      updatedAt: this.clock.now(),
    };
    await this.projects.save(updated);
    await this.reindex(updated);
    return updated;
  }

  async get(owner: UserId, id: ProjectId): Promise<Project> {
    const p = await this.projects.findById(owner, id);
    if (!p) throw notFound("project");
    return p;
  }

  list(owner: UserId, filter: ProjectFilter = {}, limit = 50, cursor?: string | null): Promise<Page<Project>> {
    return this.projects.list(owner, filter, { limit: Math.min(Math.max(limit, 1), 200), cursor });
  }

  async delete(owner: UserId, id: ProjectId): Promise<void> {
    await this.get(owner, id);
    await this.projects.delete(owner, id);
    await this.index?.removeTasksOfProject(owner, id);
    await this.index?.remove(owner, "project", id);
  }

  archive(owner: UserId, id: ProjectId): Promise<Project> {
    return this.update(owner, id, { status: "archived" });
  }

  private async checkArea(owner: UserId, id: AreaId | null | undefined) {
    if (id && !(await this.areas.findById(owner, id))) throw invalid("areaId", "that area does not exist");
  }

  private reindex(p: Project) {
    return this.index?.upsert(p.ownerId, { kind: "project", id: p.id, title: p.name, body: (p.description ?? "").slice(0, MAX_INDEXED_BODY) });
  }
}

function validate(input: Partial<ProjectInput>, creating: boolean) {
  if (creating || input.name !== undefined) {
    const name = input.name?.trim() ?? "";
    if (name.length === 0) throw invalid("name", "name is required");
    if (name.length > 120) throw invalid("name", "name must be at most 120 characters");
  }
  if (input.status !== undefined && !PROJECT_STATUSES.includes(input.status)) throw invalid("status", "unknown status");
  for (const f of ["startDate", "targetDate"] as const) {
    const v = input[f];
    if (v != null && !ISO_DATE.test(v)) throw invalid(f, "must be an ISO date (YYYY-MM-DD)");
  }
  if (input.startDate && input.targetDate && input.startDate > input.targetDate) {
    throw invalid("targetDate", "target date must not be before start date");
  }
}
