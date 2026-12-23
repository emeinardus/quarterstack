// SPDX-License-Identifier: AGPL-3.0-only
import type { Selectable } from "kysely";
import type { IdentityRepository, LinkedIdentity, UserId } from "@quarterstack/core";
import { toDate, type Db } from "../connection";
import type { IdentitiesTable } from "../schema";

export class SqlIdentityRepository implements IdentityRepository {
  constructor(private readonly db: Db) {}

  async find(provider: string, subject: string): Promise<LinkedIdentity | null> {
    const row = await this.db.kysely.selectFrom("identities").selectAll().where("provider", "=", provider).where("subject", "=", subject).executeTakeFirst();
    return row ? toIdentity(row) : null;
  }

  async listForUser(userId: UserId): Promise<LinkedIdentity[]> {
    return (await this.db.kysely.selectFrom("identities").selectAll().where("user_id", "=", userId).execute()).map(toIdentity);
  }

  async deleteForUser(userId: UserId): Promise<void> {
    await this.db.kysely.deleteFrom("identities").where("user_id", "=", userId).execute();
  }

  async save(i: LinkedIdentity): Promise<void> {
    await this.db.kysely
      .insertInto("identities")
      .values({ id: i.id, user_id: i.userId, provider: i.provider, subject: i.subject, email: i.email, created_at: this.db.ts(i.createdAt) })
      .onConflict((oc) => oc.columns(["provider", "subject"]).doNothing())
      .execute();
  }
}

function toIdentity(r: Selectable<IdentitiesTable>): LinkedIdentity {
  return { id: r.id, userId: r.user_id as UserId, provider: r.provider, subject: r.subject, email: r.email, createdAt: toDate(r.created_at) };
}
