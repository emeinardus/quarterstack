import { describe, expect, it } from "vitest";
import { sql } from "kysely";
import { AesGcmCrypto, ulid } from "@quarterstack/core";
import { createDb, ENCRYPTED_COLUMNS, migrateToLatest, rotateKeys } from "../src";

const key = (n: number) => Buffer.alloc(32, n).toString("base64");

async function setup() {
  const db = createDb("sqlite::memory:");
  await migrateToLatest(db);
  const now = db.ts(new Date());
  const user = ulid();
  await db.kysely.insertInto("users").values({ id: user, email: "a@b.c", name: "A", role: "admin", password_hash: "x", timezone: "UTC", language: null, created_at: now, updated_at: now }).execute();
  const add = async (crypto: AesGcmCrypto, login: string) => {
    const e = crypto.encrypt(`token of ${login}`);
    await db.kysely.insertInto("github_connections").values({ id: ulid(), user_id: user, github_user_id: login, login, scopes: "", token_ciphertext: e.ciphertext, token_nonce: e.nonce, key_version: e.keyVersion, expires_at: null, created_at: now, updated_at: now }).execute();
  };
  const read = async (crypto: AesGcmCrypto, login: string) => {
    const r = await db.kysely.selectFrom("github_connections").selectAll().where("login", "=", login).executeTakeFirstOrThrow();
    return crypto.decrypt({ ciphertext: r.token_ciphertext, nonce: r.token_nonce, keyVersion: Number(r.key_version) });
  };
  return { db, add, read };
}

describe("key rotation", () => {
  it("writes everything again with the new key, so the old one can be dropped", async () => {
    const { db, add, read } = await setup();
    await add(new AesGcmCrypto(key(1)), "old");
    await add(new AesGcmCrypto(key(2)), "new");
    const both = new AesGcmCrypto(key(2), 1, key(1));
    expect(await read(both, "old")).toBe("token of old");
    expect(await rotateKeys(db, both)).toEqual({ rotated: 1, alreadyCurrent: 1, unreadable: {} });
    expect(await read(new AesGcmCrypto(key(2)), "old")).toBe("token of old");
    expect(await rotateKeys(db, both)).toMatchObject({ rotated: 0, alreadyCurrent: 2 });
  });

  it("leaves values alone that neither key can read, and says so", async () => {
    const { db, add, read } = await setup();
    await add(new AesGcmCrypto(key(9)), "lost");
    await add(new AesGcmCrypto(key(1)), "old");
    expect(await rotateKeys(db, new AesGcmCrypto(key(2), 1, key(1)))).toEqual({ rotated: 1, alreadyCurrent: 0, unreadable: { github_connections: 1 } });
    expect(await read(new AesGcmCrypto(key(9)), "lost")).toBe("token of lost");
  });

  it("rotates a refresh token along with the access token", async () => {
    const { db, add } = await setup();
    const before = new AesGcmCrypto(key(1));
    await add(before, "app");
    const r = before.encrypt("refresh me");
    await db.kysely.updateTable("github_connections").set({ refresh_ciphertext: r.ciphertext, refresh_nonce: r.nonce, refresh_key_version: r.keyVersion }).execute();
    expect(await rotateKeys(db, new AesGcmCrypto(key(2), 1, key(1)))).toMatchObject({ rotated: 2 });
    const row = await db.kysely.selectFrom("github_connections").selectAll().executeTakeFirstOrThrow();
    expect(new AesGcmCrypto(key(2)).decrypt({ ciphertext: row.refresh_ciphertext!, nonce: row.refresh_nonce!, keyVersion: Number(row.refresh_key_version) })).toBe("refresh me");
  });

  it("knows every encrypted column of the schema", async () => {
    const { db } = await setup();
    const rows = await sql<{ t: string; c: string }>`select m.name as t, p.name as c from sqlite_master m join pragma_table_info(m.name) p where m.type = 'table' and p.name like '%ciphertext'`.execute(db.kysely);
    expect(rows.rows.map((r) => `${r.t}.${r.c}`).sort()).toEqual(ENCRYPTED_COLUMNS.map((c) => `${c.table}.${c.ciphertext}`).sort());
  });
});
