// SPDX-License-Identifier: AGPL-3.0-only
import type { QuarterstackConfig as Config } from "@quarterstack/config";

export type ConnectionTarget = "github" | "oidc";

export interface ConnectionResult {
  ok: boolean;
  /** not_set: nothing configured. refused: the other side says the values are wrong. unreachable: no usable answer. */
  reason: "ok" | "not_set" | "refused" | "unreachable";
}

const result = (reason: ConnectionResult["reason"]): ConnectionResult => ({ ok: reason === "ok", reason });

/** Tries the running configuration against the other side. Sends the secrets only where sign-in would send them. */
export async function testConnection(config: Config, target: ConnectionTarget, http: typeof fetch = fetch): Promise<ConnectionResult> {
  try {
    if (target === "oidc") {
      if (!config.OIDC_ISSUER) return result("not_set");
      const res = await http(`${config.OIDC_ISSUER.replace(/\/+$/, "")}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
      const body = (await res.json().catch(() => ({}))) as { authorization_endpoint?: string };
      return result(res.ok && body.authorization_endpoint ? "ok" : "unreachable");
    }
    if (!config.GITHUB_CLIENT_ID || !config.GITHUB_CLIENT_SECRET) return result("not_set");
    // A made-up code: GitHub checks the app's id and secret first and only then complains about the code.
    const res = await http(`${config.GITHUB_URL.replace(/\/+$/, "")}/login/oauth/access_token`, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: { accept: "application/json", "content-type": "application/json", "user-agent": "quarterstack" },
      body: JSON.stringify({ client_id: config.GITHUB_CLIENT_ID, client_secret: config.GITHUB_CLIENT_SECRET, code: "connection-test" }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (body.error === "bad_verification_code") return result("ok");
    return result(body.error === "incorrect_client_credentials" || res.status === 404 ? "refused" : "unreachable");
  } catch {
    return result("unreachable");
  }
}
