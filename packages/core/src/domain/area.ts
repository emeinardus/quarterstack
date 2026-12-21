// SPDX-License-Identifier: AGPL-3.0-only
import type { Brand, UserId } from "./ids";

export type AreaId = Brand<string, "AreaId">;

/**
 * An area ("Bereich") is a user-defined group for projects, cloud accounts and review rules,
 * e.g. one per client, club or side project. None is predefined.
 */
export interface Area {
  id: AreaId;
  ownerId: UserId;
  name: string;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}
