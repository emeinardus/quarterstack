// SPDX-License-Identifier: AGPL-3.0-only
import { upstream } from "@quarterstack/core";
import { GITHUB_COM, type GitHubUrls } from "./urls";

type Fetch = typeof fetch;

export interface GitHubToken {
  accessToken: string;
  scope: string;
  expiresInSeconds: number | null;
  refreshToken: string | null;
}

/** The OAuth web flow for connecting a GitHub account (the same OAuth app also serves sign-in). */
export class GitHubOAuth {
  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    /** Permissions to ask for. Only sent for classic OAuth apps; GitHub Apps have fixed permissions. */
    private readonly scopes: string | null,
    private readonly urls: GitHubUrls = GITHUB_COM,
    private readonly http: Fetch = fetch,
  ) {}

  authorizationUrl(o: { state: string; redirectUri: string }): string {
    const q = new URLSearchParams({ client_id: this.clientId, redirect_uri: o.redirectUri, state: o.state, allow_signup: "false" });
    if (this.scopes) q.set("scope", this.scopes.replace(/,/g, " "));
    return `${this.urls.web}/login/oauth/authorize?${q}`;
  }

  exchangeCode(o: { code: string; redirectUri: string }): Promise<GitHubToken> {
    return this.token({ code: o.code, redirect_uri: o.redirectUri });
  }

  /** GitHub Apps only. The old access and refresh token stop working. */
  refresh(refreshToken: string): Promise<GitHubToken> {
    return this.token({ grant_type: "refresh_token", refresh_token: refreshToken });
  }

  private async token(grant: Record<string, string>): Promise<GitHubToken> {
    let res: Response;
    try {
      res = await this.http(`${this.urls.web}/login/oauth/access_token`, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json", "user-agent": "quarterstack" },
        body: JSON.stringify({ client_id: this.clientId, client_secret: this.clientSecret, ...grant }),
      });
    } catch {
      throw upstream("GitHub could not be reached");
    }
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; scope?: string; expires_in?: number; refresh_token?: string; error_description?: string };
    if (!res.ok || !body.access_token) throw upstream(body.error_description ?? "GitHub did not return a token");
    return { accessToken: body.access_token, scope: body.scope ?? "", expiresInSeconds: body.expires_in ?? null, refreshToken: body.refresh_token ?? null };
  }
}
