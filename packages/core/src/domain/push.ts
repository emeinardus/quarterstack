// SPDX-License-Identifier: AGPL-3.0-only
import type { PushSubscriptionId, UserId } from "./ids";

/** One browser or device that agreed to get push messages. The keys come from the browser; they are not secrets of the server. */
export interface PushSubscription {
  id: PushSubscriptionId;
  userId: UserId;
  endpoint: string;
  /** Public key of the browser (base64url). */
  p256dh: string;
  /** Shared auth secret of the subscription (base64url). */
  auth: string;
  /** A short label such as the browser name, as the browser reported it; may be null. */
  userAgent: string | null;
  createdAt: Date;
  lastSuccessAt: Date | null;
  /** Failed sends in a row; the subscription is dropped after too many. */
  failures: number;
}

/** What a push message carries. Kept small: push services limit the size. */
export interface PushPayload {
  title: string;
  body: string;
  /** http(s) address to open on click, or null. */
  link: string | null;
  /** Same tag replaces an earlier message instead of stacking. */
  tag: string;
}

/** "gone": the push service says the subscription no longer exists (remove it). "failed": try again later. */
export type PushResult = "sent" | "gone" | "failed";

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 10;
/** A subscription is dropped after this many failed sends in a row. */
export const MAX_PUSH_FAILURES = 10;

/**
 * Checks where the server may send. A person supplies the endpoint, so without this check anybody could make the server
 * send requests to any address. `allowedHosts` are host names whose subdomains count too; `*` allows any public https host.
 * Returns a reason when the endpoint is refused, otherwise null.
 */
export function refuseEndpoint(endpoint: string, allowedHosts: readonly string[]): string | null {
  if (endpoint.length > 2048) return "the address is too long";
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return "not a valid address";
  }
  if (u.protocol !== "https:") return "must be an https address";
  if (u.username || u.password) return "must not contain a user name or password";
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || host === "localhost" || /^[\d.]+$/.test(host) || host.includes(":") || /\.(local|localhost|internal|lan|home|corp)$/.test(host)) return "must be a public host name";
  if (allowedHosts.includes("*")) return null;
  const ok = allowedHosts.some((h) => {
    const a = h.trim().toLowerCase();
    return a !== "" && (host === a || host.endsWith("." + a));
  });
  return ok ? null : "this push service is not allowed (see WEB_PUSH_ENDPOINT_HOSTS)";
}
