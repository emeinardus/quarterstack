// SPDX-License-Identifier: AGPL-3.0-only
import type { User, UserId, UserRepository, UserRole } from "@quarterstack/core";
import { toDate, type Db } from "../connection";
import { sql, type Selectable } from "kysely";
import type { UsersTable } from "../schema";

export class SqlUserRepository implements UserRepository {
  constructor(private readonly db: Db) {}

  async findById(id: UserId): Promise<User | null> {
    const row = await this.db.kysely.selectFrom("users").selectAll().where("id", "=", id).executeTakeFirst();
    return row ? toUser(row) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const row = await this.db.kysely.selectFrom("users").selectAll().where("email", "=", email.toLowerCase()).executeTakeFirst();
    return row ? toUser(row) : null;
  }

  async count(): Promise<number> {
    const r = await this.db.kysely.selectFrom("users").select((eb) => eb.fn.countAll<string | number>().as("n")).executeTakeFirstOrThrow();
    return Number(r.n);
  }

  async countAdmins(): Promise<number> {
    const r = await this.db.kysely.selectFrom("users").select((eb) => eb.fn.countAll<string | number>().as("n")).where("role", "=", "admin").executeTakeFirstOrThrow();
    return Number(r.n);
  }

  /** Foreign keys with cascade take everything that belongs to the person with it. */
  async delete(id: UserId): Promise<void> {
    await this.db.kysely.deleteFrom("users").where("id", "=", id).execute();
  }

  async saveFirst(u: User): Promise<boolean> {
    return this.db.kysely.transaction().execute(async (trx) => {
      // SQLite has one connection, so its transactions run one after the other. PostgreSQL needs a lock for that.
      if (this.db.dialect === "postgres") await sql`select pg_advisory_xact_lock(hashtext('quarterstack:first-account'))`.execute(trx);
      if (await trx.selectFrom("users").select("id").limit(1).executeTakeFirst()) return false;
      await trx.insertInto("users").values(this.row(u)).execute();
      return true;
    });
  }

  private row(u: User) {
    return {
      id: u.id,
      email: u.email.toLowerCase(),
      name: u.name,
      role: u.role,
      password_hash: u.passwordHash,
      timezone: u.timezone,
      timezone_confirmed: u.timezoneConfirmed ? 1 : 0,
      language: u.language ?? null,
      email_verified_at: u.emailVerifiedAt ? this.db.ts(u.emailVerifiedAt) : null,
      created_at: this.db.ts(u.createdAt),
      updated_at: this.db.ts(u.updatedAt),
    };
  }

  async save(u: User): Promise<void> {
    const row = this.row(u);
    const { id: _id, created_at: _c, ...changes } = row;
    await this.db.kysely.insertInto("users").values(row).onConflict((oc) => oc.column("id").doUpdateSet(changes)).execute();
  }
}

function toUser(r: Selectable<UsersTable>): User {
  return {
    id: r.id as UserId,
    email: r.email,
    name: r.name,
    role: r.role as UserRole,
    passwordHash: r.password_hash,
    timezone: r.timezone,
    timezoneConfirmed: r.timezone_confirmed === 1,
    language: r.language as User["language"],
    emailVerifiedAt: r.email_verified_at ? toDate(r.email_verified_at) : null,
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
  };
}
