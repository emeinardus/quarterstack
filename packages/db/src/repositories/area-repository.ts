// SPDX-License-Identifier: AGPL-3.0-only
import type { Selectable } from "kysely";
import type { Area, AreaId, AreaRepository, UserId } from "@quarterdeck/core";
import { toDate, type Db } from "../connection";
import type { AreasTable } from "../schema";

export class SqlAreaRepository implements AreaRepository {
  constructor(private readonly db: Db) {}

  async findById(owner: UserId, id: AreaId): Promise<Area | null> {
    const row = await this.db.kysely.selectFrom("areas").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return row ? toArea(row) : null;
  }

  async findBySlug(owner: UserId, slug: string): Promise<Area | null> {
    const row = await this.db.kysely.selectFrom("areas").selectAll().where("owner_id", "=", owner).where("slug", "=", slug).executeTakeFirst();
    return row ? toArea(row) : null;
  }

  async list(owner: UserId): Promise<Area[]> {
    const rows = await this.db.kysely.selectFrom("areas").selectAll().where("owner_id", "=", owner).orderBy("name").execute();
    return rows.map(toArea);
  }

  async save(a: Area): Promise<void> {
    const row = {
      id: a.id,
      owner_id: a.ownerId,
      name: a.name,
      slug: a.slug,
      display_name: a.branding.displayName,
      accent_color: a.branding.accentColor,
      logo_key: a.branding.logoKey,
      monogram: a.branding.monogram,
      created_at: this.db.ts(a.createdAt),
      updated_at: this.db.ts(a.updatedAt),
    };
    const { id: _id, owner_id: _o, created_at: _c, ...changes } = row;
    await this.db.kysely.insertInto("areas").values(row).onConflict((oc) => oc.column("id").doUpdateSet(changes)).execute();
  }
}

function toArea(r: Selectable<AreasTable>): Area {
  return {
    id: r.id as AreaId,
    ownerId: r.owner_id as UserId,
    name: r.name,
    slug: r.slug,
    branding: { displayName: r.display_name, accentColor: r.accent_color, logoKey: r.logo_key, monogram: r.monogram },
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
  };
}
