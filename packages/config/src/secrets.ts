// SPDX-License-Identifier: AGPL-3.0-only
import { createECDH, randomBytes } from "node:crypto";
import { configSchema, SECRET_KEYS } from "./schema";
import { isVapidPrivateKey, isVapidPublicKey } from "./vapid";

/** Generates the secrets an instance creates for itself (never typed in by a person). */
export function generateInstanceSecrets(): Record<string, string> {
  return {
    SESSION_SECRET: randomBytes(48).toString("base64url"),
    ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    GITHUB_WEBHOOK_SECRET: randomBytes(32).toString("hex"),
  };
}

/** Losing one of these locks people out, makes stored tokens unreadable or ends every push subscription. */
export const INSTANCE_KEYS = ["SESSION_SECRET", "ENCRYPTION_KEY", "GITHUB_WEBHOOK_SECRET", "CRON_SECRET", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"] as const;

/** `values` with the instance's own keys as they already are: `known` holds what is stored, `elsewhere` names keys set outside of the file. */
export function keepInstanceKeys(values: Record<string, string>, known: Record<string, string | undefined>, elsewhere: Iterable<string> = []): Record<string, string> {
  const out = { ...values };
  const pair = isVapidPublicKey(known.VAPID_PUBLIC_KEY ?? "") && isVapidPrivateKey(known.VAPID_PRIVATE_KEY ?? "");
  for (const key of INSTANCE_KEYS) {
    if (key.startsWith("VAPID_") && !pair) continue; // half a pair is worth nothing
    const valid = known[key] && configSchema.innerType().shape[key].safeParse(known[key]).success;
    if (key in out && valid) out[key] = known[key]!;
  }
  for (const key of elsewhere) if ((INSTANCE_KEYS as readonly string[]).includes(key)) delete out[key];
  return out;
}

/** Human-friendly one-time setup code, e.g. 7KQ4-M2XD-9PLA (no ambiguous characters). */
export function generateSetupCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(12);
  let out = "";
  for (let i = 0; i < 12; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
    if (i === 3 || i === 7) out += "-";
  }
  return out;
}

/** Masks a value for display: secrets show only their last four characters. */
export function maskValue(key: string, value: string | undefined): string | null {
  if (value === undefined || value === "") return null;
  if (!SECRET_KEYS.has(key)) return value;
  if (key === "DATABASE_URL") return redactUrl(value);
  return "•••• " + value.slice(-4);
}

/** Removes the password from a connection URL. */
export function redactUrl(value: string): string {
  try {
    const u = new URL(value);
    if (u.password) u.password = "****";
    return u.toString();
  } catch {
    return "••••";
  }
}

/** Returns a copy of an object with every secret key replaced by its mask (for logs). */
export function redact<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = SECRET_KEYS.has(k) && typeof v === "string" ? maskValue(k, v) : v;
  }
  return out;
}

/** A VAPID key pair for web push: P-256, both parts base64url (public 65 bytes uncompressed, private 32 bytes). */
export function generateVapidKeys(): { VAPID_PUBLIC_KEY: string; VAPID_PRIVATE_KEY: string } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const priv = ecdh.getPrivateKey();
  const padded = Buffer.concat([Buffer.alloc(32 - priv.length), priv]);
  return { VAPID_PUBLIC_KEY: ecdh.getPublicKey().toString("base64url"), VAPID_PRIVATE_KEY: padded.toString("base64url") };
}
