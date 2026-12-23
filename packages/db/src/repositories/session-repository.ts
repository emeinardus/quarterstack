// SPDX-License-Identifier: AGPL-3.0-only
import type { Selectable } from "kysely";
import type { Session, SessionId, SessionRepository, UserId } from "@quarterstack/core";
import { toDate, type Db } from "../connection";
import type { SessionsTable } from "../schema";

export class SqlSessionRepository implements SessionRepository {
  constructor(private readonly db: Db) {}

  async create(s: Session): Promise<void> {
    await this.db.kysely
      .insertInto("sessions")
      .values({ id: s.id, user_id: s.userId, token_hash: s.tokenHash, user_agent: s.userAgent, expires_at: this.db.ts(s.expiresAt), confirmed_at: this.db.ts(s.confirmedAt ?? s.createdAt), created_at: this.db.ts(s.createdAt) })
      .execute();
  }

  async findByTokenHash(tokenHash: string): Promise<Session | null> {
    const row = await this.db.kysely.selectFrom("sessions").selectAll().where("token_hash", "=", tokenHash).executeTakeFirst();
    return row ? toSession(row) : null;
  }

  async listForUser(userId: UserId): Promise<Session[]> {
    const rows = await this.db.kysely.selectFrom("sessions").selectAll().where("user_id", "=", userId).orderBy("created_at", "desc").execute();
    return rows.map(toSession);
  }

  async delete(userId: UserId, id: SessionId): Promise<void> {
    await this.db.kysely.deleteFrom("sessions").where("user_id", "=", userId).where("id", "=", id).execute();
  }

  async confirm(userId: UserId, id: SessionId, at: Date): Promise<void> {
    await this.db.kysely.updateTable("sessions").set({ confirmed_at: this.db.ts(at) }).where("user_id", "=", userId).where("id", "=", id).execute();
  }

  async deleteByTokenHash(tokenHash: string): Promise<void> {
    await this.db.kysely.deleteFrom("sessions").where("token_hash", "=", tokenHash).execute();
  }

  async deleteForUser(userId: UserId, exceptId?: SessionId): Promise<void> {
    let q = this.db.kysely.deleteFrom("sessions").where("user_id", "=", userId);
    if (exceptId) q = q.where("id", "!=", exceptId);
    await q.execute();
  }

  async deleteExpired(now: Date): Promise<number> {
    const r = await this.db.kysely.deleteFrom("sessions").where("expires_at", "<", this.db.ts(now)).executeTakeFirst();
    return Number(r.numDeletedRows);
  }
}

function toSession(r: Selectable<SessionsTable>): Session {
  return {
    id: r.id as SessionId,
    userId: r.user_id as UserId,
    tokenHash: r.token_hash,
    userAgent: r.user_agent,
    expiresAt: toDate(r.expires_at),
    confirmedAt: r.confirmed_at ? toDate(r.confirmed_at) : null,
    createdAt: toDate(r.created_at),
  };
}
