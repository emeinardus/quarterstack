// SPDX-License-Identifier: AGPL-3.0-only
import { contrastRatio, isHexColor, monogramFor, slugify, type Area, type AreaBranding, type AreaId } from "../domain/area";
import { ulid, type UserId } from "../domain/ids";
import { DomainError, invalid, notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { AreaRepository } from "../ports/repositories";

export interface AreaInput {
  name: string;
  branding?: Partial<AreaBranding>;
}

/** Background the accent colour is shown on in the app (dark theme surface). */
const SURFACE = "#1f2725";
const DEFAULT_ACCENT = "#9fc7b8";

export class AreaService {
  constructor(
    private readonly areas: AreaRepository,
    private readonly clock: Clock,
  ) {}

  async create(owner: UserId, input: AreaInput): Promise<Area> {
    const name = validName(input.name);
    const slug = slugify(name) || "bereich";
    if (await this.areas.findBySlug(owner, slug)) throw new DomainError("conflict", `an area with the slug "${slug}" already exists`);
    const now = this.clock.now();
    const area: Area = {
      id: ulid(now.getTime()) as AreaId,
      ownerId: owner,
      name,
      slug,
      branding: validBranding({ displayName: name, accentColor: DEFAULT_ACCENT, logoKey: null, monogram: monogramFor(name), ...input.branding }),
      createdAt: now,
      updatedAt: now,
    };
    await this.areas.save(area);
    return area;
  }

  async update(owner: UserId, id: AreaId, input: Partial<AreaInput>): Promise<Area> {
    const area = await this.get(owner, id);
    const updated: Area = {
      ...area,
      ...(input.name !== undefined && { name: validName(input.name) }),
      branding: validBranding({ ...area.branding, ...input.branding }),
      updatedAt: this.clock.now(),
    };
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

function validBranding(b: AreaBranding): AreaBranding {
  const displayName = b.displayName.trim();
  if (!displayName || displayName.length > 60) throw invalid("branding.displayName", "display name must be 1 to 60 characters");
  if (!isHexColor(b.accentColor)) throw invalid("branding.accentColor", "accent colour must be #rrggbb");
  // Accent is used for buttons, links and focus rings on dark surfaces: require 3:1 (WCAG 2.2, non-text contrast).
  if (contrastRatio(b.accentColor, SURFACE) < 3) throw invalid("branding.accentColor", "accent colour is too dark for the interface (needs 3:1 contrast)");
  const monogram = b.monogram.trim().toUpperCase();
  if (!monogram || monogram.length > 4) throw invalid("branding.monogram", "monogram must be 1 to 4 characters");
  return { displayName, accentColor: b.accentColor.toLowerCase(), logoKey: b.logoKey, monogram };
}
