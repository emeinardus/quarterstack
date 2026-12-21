// SPDX-License-Identifier: AGPL-3.0-only
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Crypto, EncryptedValue } from "./ports/infrastructure";

/**
 * AES-256-GCM with a fresh nonce per value. Supports key rotation: new values use the
 * current key; values written with the previous key stay readable until re-encrypted.
 */
export class AesGcmCrypto implements Crypto {
  private readonly keys = new Map<number, Buffer>();

  constructor(
    currentKeyBase64: string,
    private readonly currentVersion = 1,
    previousKeyBase64?: string,
  ) {
    this.keys.set(currentVersion, decodeKey(currentKeyBase64));
    if (previousKeyBase64) this.keys.set(currentVersion - 1, decodeKey(previousKeyBase64));
  }

  encrypt(plaintext: string): EncryptedValue {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.keys.get(this.currentVersion)!, nonce);
    const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
    return { ciphertext: body.toString("base64"), nonce: nonce.toString("base64"), keyVersion: this.currentVersion };
  }

  decrypt(value: EncryptedValue): string {
    const key = this.keys.get(value.keyVersion);
    if (!key) throw new Error(`no key for version ${value.keyVersion}`);
    const body = Buffer.from(value.ciphertext, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(value.nonce, "base64"));
    decipher.setAuthTag(body.subarray(body.length - 16));
    return Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]).toString("utf8");
  }

  needsReencryption(value: EncryptedValue): boolean {
    return value.keyVersion !== this.currentVersion;
  }
}

function decodeKey(b64: string): Buffer {
  const key = Buffer.from(b64, "base64");
  if (key.length !== 32) throw new Error("encryption key must be 32 bytes");
  return key;
}
