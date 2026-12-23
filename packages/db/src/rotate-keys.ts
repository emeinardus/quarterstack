// SPDX-License-Identifier: AGPL-3.0-only
import type { Crypto } from "@quarterstack/core";
import type { Db } from "./connection";

/** Every column pair that holds an encrypted value. A new one belongs here; a test compares with the schema. */
export const ENCRYPTED_COLUMNS = [
  { table: "github_connections", ciphertext: "token_ciphertext", nonce: "token_nonce", version: "key_version" },
  { table: "github_connections", ciphertext: "refresh_ciphertext", nonce: "refresh_nonce", version: "refresh_key_version" },
  { table: "cloud_accounts", ciphertext: "credentials_ciphertext", nonce: "credentials_nonce", version: "key_version" },
] as const;

export interface RotationResult {
  rotated: number;
  alreadyCurrent: number;
  /** Values neither key can read, per table. They are left as they are. */
  unreadable: Record<string, number>;
}

/** Writes every stored secret again with the current key. All in one transaction. */
export async function rotateKeys(db: Db, crypto: Crypto & { needsReencryption(v: { ciphertext: string; nonce: string; keyVersion: number }): boolean }): Promise<RotationResult> {
  return db.kysely.transaction().execute(async (trx) => {
    const result: RotationResult = { rotated: 0, alreadyCurrent: 0, unreadable: {} };
    for (const c of ENCRYPTED_COLUMNS) {
      // The table and column names differ per row of the list, which Kysely's types cannot follow.
      const t = trx as unknown as import("kysely").Kysely<Record<string, Record<string, unknown>>>;
      const rows = await t.selectFrom(c.table).select(["id", c.ciphertext, c.nonce, c.version]).where(c.ciphertext, "is not", null).execute();
      for (const row of rows) {
        const value = { ciphertext: String(row[c.ciphertext]), nonce: String(row[c.nonce]), keyVersion: Number(row[c.version]) };
        if (!crypto.needsReencryption(value)) {
          result.alreadyCurrent++;
          continue;
        }
        let plain: string;
        try {
          plain = crypto.decrypt(value);
        } catch {
          result.unreadable[c.table] = (result.unreadable[c.table] ?? 0) + 1;
          continue;
        }
        const next = crypto.encrypt(plain);
        // Matching the old nonce too: a value the running server replaced meanwhile is not overwritten.
        await t.updateTable(c.table).set({ [c.ciphertext]: next.ciphertext, [c.nonce]: next.nonce, [c.version]: next.keyVersion }).where("id", "=", row.id).where(c.nonce, "=", value.nonce).execute();
        result.rotated++;
      }
    }
    return result;
  });
}
