// SPDX-License-Identifier: AGPL-3.0-only
import type { ExternalIdentity } from "@quarterstack/core";
import { GITHUB_COM, type GitHubUrls } from "../github/urls";

/** An external sign-in method. The core only sees the resulting ExternalIdentity. */
export interface LoginProvider {
  readonly id: string;
  /** Button label in the sign-in screen. */
  readonly label: string;
  authorizationUrl(o: { state: string; codeVerifier: string; redirectUri: string }): Promise<string>;
  /** Exchanges the callback for the identity. `callbackUrl` is the full URL the provider redirected to. */
  callback(o: { callbackUrl: URL; state: string; codeVerifier: string; redirectUri: string }): Promise<ExternalIdentity>;
}

type Fetch = typeof fetch;


/** Sign in with GitHub (OAuth). Uses the same client id and secret as the GitHub connection. */
export class GitHubLoginProvider implements LoginProvider {
  readonly id = "github";
  readonly label = "GitHub";

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly http: Fetch = fetch,
    private readonly urls: GitHubUrls = GITHUB_COM,
  ) {}

  async authorizationUrl({ state, redirectUri }: { state: string; redirectUri: string }) {
    const u = new URL(`${this.urls.web}/login/oauth/authorize`);
    u.search = new URLSearchParams({ client_id: this.clientId, redirect_uri: redirectUri, scope: "read:user user:email", state, allow_signup: "false" }).toString();
    return u.toString();
  }

  async callback({ callbackUrl, state, redirectUri }: { callbackUrl: URL; state: string; redirectUri: string }): Promise<ExternalIdentity> {
    if (callbackUrl.searchParams.get("state") !== state) throw new Error("state mismatch");
    const code = callbackUrl.searchParams.get("code");
    if (!code) throw new Error(callbackUrl.searchParams.get("error_description") ?? "no code from GitHub");
    const tokenRes = await this.http(`${this.urls.web}/login/oauth/access_token`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: this.clientId, client_secret: this.clientSecret, code, redirect_uri: redirectUri }),
    });
    const token = (await tokenRes.json()) as { access_token?: string; error_description?: string };
    if (!token.access_token) throw new Error(token.error_description ?? "GitHub did not return a token");
    const headers = { authorization: `Bearer ${token.access_token}`, accept: "application/vnd.github+json", "user-agent": "quarterstack" };
    const user = (await (await this.http(`${this.urls.api}/user`, { headers })).json()) as { id: number; login: string; name: string | null };
    const emails = (await (await this.http(`${this.urls.api}/user/emails`, { headers })).json()) as { email: string; primary: boolean; verified: boolean }[];
    const primary = Array.isArray(emails) ? (emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified)) : undefined;
    return { provider: this.id, subject: String(user.id), email: primary?.email ?? null, emailVerified: !!primary, name: user.name ?? user.login };
  }
}

/**
 * Any OpenID Connect provider (Keycloak, Authentik, Auth0, Microsoft Entra, Google, Supabase Auth's OAuth server, …).
 * Discovery, PKCE and ID-token validation are done by openid-client.
 */
export class OidcLoginProvider implements LoginProvider {
  readonly id = "oidc";
  private config: Promise<unknown> | null = null;

  constructor(
    private readonly issuer: string,
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly scopes: string,
    readonly label: string,
  ) {}

  private async client() {
    const oc = await import("openid-client");
    // The operator chose http for the issuer, for example a provider inside of the same network.
    const plain = new URL(this.issuer).protocol === "http:";
    this.config ??= oc.discovery(new URL(this.issuer), this.clientId, this.clientSecret, undefined, plain ? { execute: [oc.allowInsecureRequests] } : undefined);
    this.config.catch(() => (this.config = null));
    return { oc, config: (await this.config) as Awaited<ReturnType<typeof oc.discovery>> };
  }

  async authorizationUrl({ state, codeVerifier, redirectUri }: { state: string; codeVerifier: string; redirectUri: string }) {
    const { oc, config } = await this.client();
    const challenge = await oc.calculatePKCECodeChallenge(codeVerifier);
    return oc
      .buildAuthorizationUrl(config, { redirect_uri: redirectUri, scope: this.scopes, state, code_challenge: challenge, code_challenge_method: "S256" })
      .toString();
  }

  async callback({ callbackUrl, state, codeVerifier }: { callbackUrl: URL; state: string; codeVerifier: string }): Promise<ExternalIdentity> {
    const { oc, config } = await this.client();
    const tokens = await oc.authorizationCodeGrant(config, callbackUrl, { pkceCodeVerifier: codeVerifier, expectedState: state });
    const claims = tokens.claims();
    if (!claims) throw new Error("the provider returned no ID token");
    let email = typeof claims.email === "string" ? claims.email : null;
    let verified = claims.email_verified === true;
    let name = typeof claims.name === "string" ? claims.name : null;
    if (!email && tokens.access_token) {
      const info = await oc.fetchUserInfo(config, tokens.access_token, claims.sub);
      email = typeof info.email === "string" ? info.email : null;
      verified = info.email_verified === true;
      name ??= typeof info.name === "string" ? info.name : null;
    }
    return { provider: this.id, subject: claims.sub, email, emailVerified: verified, name };
  }
}
