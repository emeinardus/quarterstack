// SPDX-License-Identifier: AGPL-3.0-only

/** True when the value is a base64url VAPID public key (an uncompressed P-256 point, 65 bytes). */
export function isVapidPublicKey(value: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(value) && value.length === 87 && Buffer.from(value, "base64url").length === 65 && Buffer.from(value, "base64url")[0] === 4;
}

/** True when the value is a base64url VAPID private key (32 bytes). */
export function isVapidPrivateKey(value: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(value) && value.length === 43 && Buffer.from(value, "base64url").length === 32;
}
