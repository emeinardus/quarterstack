// SPDX-License-Identifier: AGPL-3.0-only
import type { PasswordResetRepository, UserId } from "@quarterstack/core";
import { toDate, type Db } from "../connection";

export class SqlPasswordResetRepository implements PasswordResetRepository {
  constructor(private readonly db: Db) {}

  async create(r: { tokenHash: string; userId: UserId; expiresAt: Date }): Promise<void> {
    await this.db.kysely.insertInto("password_resets").values({ token_hash: r.tokenHash, user_id: r.userId, expires_at: this.db.ts(r.expiresAt) }).execute();
  }

  async take(tokenHash: string): Promise<{ userId: UserId; expiresAt: Date } | null> {
    // One statement, so two requests with the same link cannot both succeed.
    const row = await this.db.kysely.deleteFrom("password_resets").where("token_hash", "=", tokenHash).returning(["user_id", "expires_at"]).executeTakeFirst();
    return row ? { userId: row.user_id as UserId, expiresAt: toDate(row.expires_at) } : null;
  }

  async deleteForUser(userId: UserId): Promise<void> {
    await this.db.kysely.deleteFrom("password_resets").where("user_id", "=", userId).execute();
  }
}
