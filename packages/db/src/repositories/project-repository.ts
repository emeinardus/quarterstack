// SPDX-License-Identifier: AGPL-3.0-only
import type { AreaId, Page, PageRequest, Project, ProjectFilter, ProjectId, ProjectRepository, ProjectStatus, UserId } from "@quarterstack/core";
import { toDate, type Db } from "../connection";
import type { Selectable } from "kysely";
import type { ProjectsTable } from "../schema";

export class SqlProjectRepository implements ProjectRepository {
  constructor(private readonly db: Db) {}

  async findById(owner: UserId, id: ProjectId): Promise<Project | null> {
    const row = await this.db.kysely.selectFrom("projects").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return row ? toProject(row) : null;
  }

  async list(owner: UserId, filter: ProjectFilter, page: PageRequest): Promise<Page<Project>> {
    let q = this.db.kysely.selectFrom("projects").selectAll().where("owner_id", "=", owner);
    if (filter.status?.length) q = q.where("status", "in", filter.status);
    if (filter.areaId) q = q.where("area_id", "=", filter.areaId);
    if (page.cursor) q = q.where("id", "<", page.cursor);
    const rows = await q.orderBy("id", "desc").limit(page.limit + 1).execute();
    const items = rows.slice(0, page.limit).map(toProject);
    return { items, nextCursor: rows.length > page.limit ? items[items.length - 1]!.id : null };
  }

  async save(p: Project): Promise<void> {
    const row = {
      id: p.id,
      owner_id: p.ownerId,
      area_id: p.areaId,
      name: p.name,
      description: p.description,
      status: p.status,
      start_date: p.startDate,
      target_date: p.targetDate,
      created_at: this.db.ts(p.createdAt),
      updated_at: this.db.ts(p.updatedAt),
    };
    const { id: _id, owner_id: _owner, created_at: _created, ...changes } = row;
    await this.db.kysely
      .insertInto("projects")
      .values(row)
      .onConflict((oc) => oc.column("id").doUpdateSet(changes))
      .execute();
  }

  async delete(owner: UserId, id: ProjectId): Promise<void> {
    await this.db.kysely.deleteFrom("projects").where("owner_id", "=", owner).where("id", "=", id).execute();
  }
}

function toProject(r: Selectable<ProjectsTable>): Project {
  return {
    id: r.id as ProjectId,
    ownerId: r.owner_id as UserId,
    areaId: r.area_id as AreaId | null,
    name: r.name,
    description: r.description,
    status: r.status as ProjectStatus,
    startDate: r.start_date,
    targetDate: r.target_date,
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
  };
}
