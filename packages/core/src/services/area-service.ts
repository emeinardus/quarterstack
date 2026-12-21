// SPDX-License-Identifier: AGPL-3.0-only
import { slugify, type Area, type AreaId } from "../domain/area";
import { ulid, type UserId } from "../domain/ids";
import { DomainError, invalid, notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { AreaRepository } from "../ports/repositories";

export class AreaService {
  constructor(
    private readonly areas: AreaRepository,
    private readonly clock: Clock,
  ) {}

  async create(owner: UserId, input: { name: string }): Promise<Area> {
    const name = validName(input.name);
    const slug = slugify(name) || "area";
    if (await this.areas.findBySlug(owner, slug)) throw new DomainError("conflict", `an area with the slug "${slug}" already exists`);
    const now = this.clock.now();
    const area: Area = { id: ulid(now.getTime()) as AreaId, ownerId: owner, name, slug, createdAt: now, updatedAt: now };
    await this.areas.save(area);
    return area;
  }

  async rename(owner: UserId, id: AreaId, name: string): Promise<Area> {
    const area = await this.get(owner, id);
    const updated = { ...area, name: validName(name), updatedAt: this.clock.now() };
    await this.areas.save(updated);
    return updated;
  }

  async get(owner: UserId, id: AreaId): Promise<Area> {
    const a = await this.areas.findById(owner, id);
    if (!a) throw notFound("area");
    return a;
  }

  list(owner: UserId): Promise<Area[]> {
    return this.areas.list(owner);
  }
}

function validName(name: string): string {
  const n = name.trim();
  if (!n) throw invalid("name", "name is required");
  if (n.length > 60) throw invalid("name", "name must be at most 60 characters");
  return n;
}
