// SPDX-License-Identifier: AGPL-3.0-only
import type { User, UserId, UserRepository, UserRole } from "@quarterdeck/core";
import { toDate, type Db } from "../connection";
import type { Selectable } from "kysely";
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

  async save(u: User): Promise<void> {
    const row = {
      id: u.id,
      email: u.email.toLowerCase(),
      name: u.name,
      role: u.role,
      password_hash: u.passwordHash,
      timezone: u.timezone,
      language: u.language ?? null,
      created_at: this.db.ts(u.createdAt),
      updated_at: this.db.ts(u.updatedAt),
    };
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
    language: r.language as User["language"],
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
  };
}
