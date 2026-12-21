// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import { ulid, type PushSubscriptionId, type UserId } from "../domain/ids";
import { MAX_PUSH_FAILURES, MAX_PUSH_SUBSCRIPTIONS_PER_USER, refuseEndpoint, type PushPayload, type PushSubscription } from "../domain/push";
import { DomainError, invalid } from "../errors";
import type { Clock, Logger } from "../ports/infrastructure";
import type { PushDelivery, PushSender, PushSubscriptionRepository } from "../ports/push";

export interface PushSettings {
  /** The public VAPID key browsers need to subscribe. */
  publicKey: string;
  /** Hosts the server may send to; see `refuseEndpoint`. */
  allowedHosts: readonly string[];
}

export interface SubscribeInput {
  endpoint: unknown;
  p256dh: unknown;
  auth: unknown;
  userAgent?: unknown;
}

const B64URL = /^[A-Za-z0-9_-]+$/;

/** What a person sees of a device. The endpoint itself stays on the server; `fingerprint` lets a browser recognise its own entry. */
export interface PushDevice {
  id: PushSubscriptionId;
  userAgent: string | null;
  createdAt: Date;
  lastSuccessAt: Date | null;
  failures: number;
  /** First 16 hex digits of the SHA-256 of the endpoint. */
  fingerprint: string;
}

export const endpointFingerprint = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex").slice(0, 16);

const toDevice = (s: PushSubscription): PushDevice => ({ id: s.id, userAgent: s.userAgent, createdAt: s.createdAt, lastSuccessAt: s.lastSuccessAt, failures: s.failures, fingerprint: endpointFingerprint(s.endpoint) });

/** Keeps the devices of a person that get push messages and sends to them. */
export class PushService implements PushDelivery {
  constructor(
    private readonly repo: PushSubscriptionRepository,
    private readonly sender: PushSender,
    private readonly clock: Clock,
    private readonly settings: PushSettings,
    private readonly logger?: Logger,
  ) {}

  info() {
    return { enabled: true as const, publicKey: this.settings.publicKey };
  }

  async list(owner: UserId): Promise<PushDevice[]> {
    // The endpoint is a secret URL of the push service: it is never sent back to the browser.
    return (await this.repo.listForUser(owner)).map(toDevice);
  }

  async subscribe(owner: UserId, input: SubscribeInput) {
    const endpoint = typeof input.endpoint === "string" ? input.endpoint : "";
    const refused = refuseEndpoint(endpoint, this.settings.allowedHosts);
    if (refused) throw invalid("endpoint", refused);
    const p256dh = typeof input.p256dh === "string" ? input.p256dh : "";
    const auth = typeof input.auth === "string" ? input.auth : "";
    if (!B64URL.test(p256dh) || Buffer.from(p256dh, "base64url").length !== 65) throw invalid("keys.p256dh", "not a push key");
    if (!B64URL.test(auth) || Buffer.from(auth, "base64url").length !== 16) throw invalid("keys.auth", "not a push auth secret");
    const userAgent = typeof input.userAgent === "string" ? input.userAgent.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 200) || null : null;

    const existing = await this.repo.findByEndpoint(owner, endpoint);
    if (!existing && (await this.repo.count(owner)) >= MAX_PUSH_SUBSCRIPTIONS_PER_USER) {
      throw new DomainError("conflict", `at most ${MAX_PUSH_SUBSCRIPTIONS_PER_USER} devices; remove one first`);
    }
    const stored = await this.repo.upsert({
      id: (existing?.id ?? ulid()) as PushSubscriptionId,
      userId: owner,
      endpoint,
      p256dh,
      auth,
      userAgent,
      createdAt: existing?.createdAt ?? this.clock.now(),
      lastSuccessAt: existing?.lastSuccessAt ?? null,
      failures: 0,
    });
    return toDevice(stored);
  }

  async unsubscribe(owner: UserId, id: string): Promise<void> {
    await this.repo.delete(owner, id as PushSubscriptionId);
  }

  /** Sends a message to every device of the person. Failures are noted per device and never thrown. */
  async deliver(userId: UserId, payload: PushPayload): Promise<void> {
    let subs: PushSubscription[];
    try {
      subs = await this.repo.listForUser(userId);
    } catch (err) {
      this.logger?.warn({ err: err instanceof Error ? err.message : String(err) }, "push: could not read subscriptions");
      return;
    }
    await Promise.all(subs.map((s) => this.sendOne(s, payload)));
  }

  /** Sends a test message; returns how many devices accepted it. */
  async test(owner: UserId, payload: PushPayload): Promise<{ devices: number; sent: number }> {
    const subs = await this.repo.listForUser(owner);
    if (subs.length === 0) throw new DomainError("conflict", "no device is subscribed yet");
    const results = await Promise.all(subs.map((s) => this.sendOne(s, payload)));
    return { devices: subs.length, sent: results.filter((r) => r === "sent").length };
  }

  private async sendOne(s: PushSubscription, payload: PushPayload): Promise<"sent" | "gone" | "failed"> {
    let result: "sent" | "gone" | "failed";
    try {
      result = await this.sender.send({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, payload);
    } catch {
      result = "failed";
    }
    try {
      if (result === "sent") await this.repo.recordSuccess(s.id, this.clock.now());
      else if (result === "gone") await this.repo.deleteById(s.id);
      else if ((await this.repo.recordFailure(s.id)) >= MAX_PUSH_FAILURES) await this.repo.deleteById(s.id);
    } catch {
      /* bookkeeping only */
    }
    return result;
  }
}

/** Shortens a notification for a push message and keeps only an http(s) link. */
export function pushPayload(n: { id: string; title: string; body: string; link: string | null }): PushPayload {
  let link: string | null = null;
  if (n.link) {
    try {
      const u = new URL(n.link);
      if (u.protocol === "https:" || u.protocol === "http:") link = u.toString().slice(0, 1000);
    } catch {
      /* not an address */
    }
  }
  return { title: n.title.slice(0, 120), body: n.body.replace(/\s+/g, " ").trim().slice(0, 200), link, tag: n.id };
}
