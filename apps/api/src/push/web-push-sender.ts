// SPDX-License-Identifier: AGPL-3.0-only
import type { PushPayload, PushResult, PushSender, PushTarget } from "@quarterstack/core";
import type { RequestOptions } from "web-push";

export interface VapidDetails {
  subject: string;
  publicKey: string;
  privateKey: string;
}

type Transport = (subscription: { endpoint: string; keys: { p256dh: string; auth: string } }, body: string, options: RequestOptions) => Promise<unknown>;

// web-push is ESM only. A static import compiles to require(), which fails on runtimes without require(esm)
// (Vercel, older Node 22), so the library is loaded on first use.
const sendWithLibrary: Transport = async (s, b, o) => {
  const { default: webpush } = await import("web-push");
  return webpush.sendNotification(s, b, o);
};

/** Sends web push messages (RFC 8030, encrypted per RFC 8291, signed with VAPID per RFC 8292) with the `web-push` library. */
export class WebPushSender implements PushSender {
  constructor(
    private readonly vapid: VapidDetails,
    private readonly transport: Transport = sendWithLibrary,
  ) {}

  async send(target: PushTarget, payload: PushPayload): Promise<PushResult> {
    const body = JSON.stringify({ title: payload.title, body: payload.body, link: payload.link, tag: payload.tag });
    try {
      await this.transport({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, body, {
        vapidDetails: this.vapid,
        TTL: 24 * 3600,
        urgency: "normal",
        timeout: 10_000,
      });
      return "sent";
    } catch (err) {
      const status = typeof err === "object" && err !== null && "statusCode" in err ? Number((err as { statusCode: unknown }).statusCode) : 0;
      // 404 and 410: the subscription no longer exists. Everything else (limits, outages, bad requests) may pass.
      return status === 404 || status === 410 ? "gone" : "failed";
    }
  }
}

/** Subject for VAPID: the configured one, else the public address of the instance. */
export function vapidSubject(configured: string | undefined, publicUrl: string): string {
  return configured && configured.trim() ? configured.trim() : publicUrl.replace(/\/+$/, "");
}
