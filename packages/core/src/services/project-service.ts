// SPDX-License-Identifier: AGPL-3.0-only
import type { AreaId } from "../domain/area";
import { ulid, type ProjectId, type UserId } from "../domain/ids";
import { PROJECT_STATUSES, type Project, type ProjectStatus } from "../domain/project";
import { invalid, notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { Page, ProjectFilter, ProjectRepository } from "../ports/repositories";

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
  ) {}

  async create(owner: UserId, input: ProjectInput): Promise<Project> {
    validate(input, true);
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
    return project;
  }

  async update(owner: UserId, id: ProjectId, input: Partial<ProjectInput>): Promise<Project> {
    const existing = await this.get(owner, id);
    validate(input, false);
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
  }

  archive(owner: UserId, id: ProjectId): Promise<Project> {
    return this.update(owner, id, { status: "archived" });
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
