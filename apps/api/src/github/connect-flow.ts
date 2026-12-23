// SPDX-License-Identifier: AGPL-3.0-only
import { invalid, type GitHubConnectionInfo, type GitHubService, type UserId } from "@quarterstack/core";
import { newFlow, type FlowState } from "../auth/flow-cookie";
import type { GitHubOAuth } from "./oauth";

export const CONNECT_PROVIDER = "github-connect";

/** Start and end of "connect a GitHub account". The signed flow cookie ties the callback to the person who started it. */
export class GitHubConnectFlow {
  constructor(
    private readonly oauth: GitHubOAuth,
    private readonly github: GitHubService,
    private readonly redirectUri: string,
  ) {}

  start(userId: UserId, returnTo: string): { flow: FlowState; url: string } {
    const flow = { ...newFlow(CONNECT_PROVIDER, returnTo), userId };
    return { flow, url: this.oauth.authorizationUrl({ state: flow.state, redirectUri: this.redirectUri }) };
  }

  async complete(flow: FlowState, callbackUrl: URL): Promise<GitHubConnectionInfo> {
    if (!flow.userId) throw invalid("flow", "sign-in expired, please try again");
    if (callbackUrl.searchParams.get("state") !== flow.state) throw invalid("state", "state mismatch, please try again");
    const code = callbackUrl.searchParams.get("code");
    if (!code) throw invalid("code", callbackUrl.searchParams.get("error_description") ?? "GitHub did not send a code");
    const token = await this.oauth.exchangeCode({ code, redirectUri: this.redirectUri });
    return this.github.connect(flow.userId as UserId, { token: token.accessToken, scopes: token.scope, expiresInSeconds: token.expiresInSeconds, refreshToken: token.refreshToken });
  }
}
