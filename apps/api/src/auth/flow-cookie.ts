// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Short-lived, signed cookie that carries state and PKCE verifier between start and callback. */
export interface FlowState {
  provider: string;
  state: string;
  verifier: string;
  redirect: string;
  /** Set when a signed-in person starts an action that returns through a provider (e.g. connecting GitHub). */
  userId?: string;
  /** The setup code was right: this sign-in may create the first account. */
  mayBeFirst?: true;
  exp: number;
}

export const FLOW_COOKIE = "qs_signin";

export function newFlow(provider: string, redirect: string, now = Date.now()): FlowState {
  return { provider, state: randomBytes(16).toString("base64url"), verifier: randomBytes(32).toString("base64url"), redirect, exp: now + 10 * 60_000 };
}

export function sealFlow(flow: FlowState, secret: string): string {
  const body = Buffer.from(JSON.stringify(flow)).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

export function openFlow(value: string | undefined, secret: string, now = Date.now()): FlowState | null {
  if (!value) return null;
  const [body, sig] = value.split(".");
  if (!body || !sig) return null;
  const expected = sign(body, secret);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const flow = JSON.parse(Buffer.from(body, "base64url").toString()) as FlowState;
  return flow.exp > now ? flow : null;
}

function sign(body: string, secret: string) {
  return createHmac("sha256", secret).update(body).digest("base64url");
}
