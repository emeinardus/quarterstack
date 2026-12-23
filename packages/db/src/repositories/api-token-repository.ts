// SPDX-License-Identifier: AGPL-3.0-only
import type { ApiToken, ApiTokenId, ApiTokenRepository, ApiTokenScope, UserId } from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { ApiTokensTable } from "../schema";

const toToken = (r: Selectable<ApiTokensTable>): ApiToken => ({
  id: r.id as ApiTokenId,
  ownerId: r.owner_id as UserId,
  name: r.name,
  scope: r.scope as ApiTokenScope,
  prefix: r.prefix,
  tokenHash: r.token_hash,
  createdAt: toDate(r.created_at),
  lastUsedAt: r.last_used_at ? toDate(r.last_used_at) : null,
  expiresAt: r.expires_at ? toDate(r.expires_at) : null,
});

export class SqlApiTokenRepository implements ApiTokenRepository {
  constructor(private readonly db: Db) {}

  async insert(t: ApiToken): Promise<void> {
    await this.db.kysely
      .insertInto("api_tokens")
      .values({ id: t.id, owner_id: t.ownerId, name: t.name, scope: t.scope, prefix: t.prefix, token_hash: t.tokenHash, created_at: this.db.ts(t.createdAt), last_used_at: null, expires_at: t.expiresAt ? this.db.ts(t.expiresAt) : null })
      .execute();
  }

  async findByHash(tokenHash: string): Promise<ApiToken | null> {
    const r = await this.db.kysely.selectFrom("api_tokens").selectAll().where("token_hash", "=", tokenHash).executeTakeFirst();
    return r ? toToken(r) : null;
  }

  async listForUser(owner: UserId): Promise<ApiToken[]> {
    return (await this.db.kysely.selectFrom("api_tokens").selectAll().where("owner_id", "=", owner).orderBy("id", "desc").execute()).map(toToken);
  }

  async touch(id: ApiTokenId, at: Date): Promise<void> {
    await this.db.kysely.updateTable("api_tokens").set({ last_used_at: this.db.ts(at) }).where("id", "=", id).execute();
  }

  async deleteForUser(owner: UserId): Promise<void> {
    await this.db.kysely.deleteFrom("api_tokens").where("owner_id", "=", owner).execute();
  }

  async delete(owner: UserId, id: ApiTokenId): Promise<void> {
    await this.db.kysely.deleteFrom("api_tokens").where("owner_id", "=", owner).where("id", "=", id).execute();
  }
}
