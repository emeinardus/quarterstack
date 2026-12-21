import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { AesGcmCrypto, ulid } from "../src";

describe("ulid", () => {
  it("is 26 characters and sorts by time", () => {
    const a = ulid(1_000_000);
    const b = ulid(2_000_000);
    expect(a).toHaveLength(26);
    expect(a < b).toBe(true);
  });
});

describe("AesGcmCrypto", () => {
  const k1 = randomBytes(32).toString("base64");
  const k2 = randomBytes(32).toString("base64");

  it("round-trips and uses a fresh nonce", () => {
    const c = new AesGcmCrypto(k1);
    const a = c.encrypt("gho_token");
    const b = c.encrypt("gho_token");
    expect(a.ciphertext).not.toBe(b.ciphertext);
    expect(c.decrypt(a)).toBe("gho_token");
  });

  it("reads values written with the previous key after rotation", () => {
    const old = new AesGcmCrypto(k1, 1).encrypt("secret");
    const rotated = new AesGcmCrypto(k2, 2, k1);
    expect(rotated.decrypt(old)).toBe("secret");
    expect(rotated.needsReencryption(old)).toBe(true);
  });

  it("rejects tampered data", () => {
    const c = new AesGcmCrypto(k1);
    const v = c.encrypt("x");
    const bytes = Buffer.from(v.ciphertext, "base64");
    bytes[0] = bytes[0]! ^ 1;
    expect(() => c.decrypt({ ...v, ciphertext: bytes.toString("base64") })).toThrow();
  });
});
