// SPDX-License-Identifier: AGPL-3.0-only
import type { FailureLimiter } from "../http/rate-limit";
import { randomBytes } from "node:crypto";
import { Controller, Get, Inject, Optional, Param, Query, Req, Res } from "@nestjs/common";
import type { AuthService } from "@quarterstack/core";
import type { Response } from "express";
import { FLOW_COOKIE, newFlow, openFlow, sealFlow } from "../auth/flow-cookie";
import type { LoginProvider } from "../auth/login-providers";
import { Public, type AuthedRequest } from "../http/auth.guard";
import { readCookie, setSessionCookies, type CookiePolicy } from "../http/cookies";
import { CONNECT_PROVIDER, type GitHubConnectFlow } from "../github/connect-flow";
import { AUTH, COOKIE_POLICY, GITHUB_CONNECT, LOGIN_PROVIDERS, LOGIN_LIMITER, SIGNIN_SETTINGS } from "../tokens";

export interface SigninSettings {
  /** Base URL of the API, e.g. https://api.example.org/api */
  apiBase: string;
  /** Where the web app runs; sign-in returns there. */
  webUrl: string;
  /** Other allowed origins of the web app (CORS_ORIGINS). */
  allowedOrigins: string[];
  secret: string;
}

/** Start and callback for external sign-in providers. The result is a normal Quarterstack session. */
@Public()
@Controller("api/v1/auth")
export class ExternalAuthController {
  constructor(
    @Inject(AUTH) private readonly auth: AuthService,
    @Inject(LOGIN_PROVIDERS) private readonly providers: Map<string, LoginProvider>,
    @Inject(SIGNIN_SETTINGS) private readonly settings: SigninSettings,
    @Inject(COOKIE_POLICY) private readonly cookies: CookiePolicy,
    @Inject(LOGIN_LIMITER) private readonly limiter: FailureLimiter,
    @Optional() @Inject(GITHUB_CONNECT) private readonly githubConnect: GitHubConnectFlow | null = null,
  ) {}

  @Get(":provider/start")
  async start(@Param("provider") id: string, @Query("redirect") redirect: string | undefined, @Query("code") code: string | undefined, @Req() req: AuthedRequest, @Res() res: Response) {
    const provider = this.providers.get(id);
    if (!provider) return res.status(404).type("application/problem+json").json({ type: "about:blank", title: "Not Found", status: 404, detail: "sign-in method not enabled" });
    const flow = newFlow(id, this.safeRedirect(redirect));
    // The first account needs the setup code; the signed flow cookie remembers that it was right.
    if (code && (await this.auth.firstAccount())) {
      const key = `setup-code:${req.ip ?? "unknown"}`;
      this.limiter.assertAllowed(key);
      if (this.auth.isFirstAccountCode(code)) flow.mayBeFirst = true;
      else this.limiter.fail(key);
    }
    let url: string;
    try {
      url = await provider.authorizationUrl({ state: flow.state, codeVerifier: flow.verifier, redirectUri: this.redirectUri(id) });
    } catch {
      const back = new URL(flow.redirect);
      back.searchParams.set("login_error", `${provider.label} could not be reached, please try again later`);
      return res.redirect(302, back.toString());
    }
    // Lax so the cookie comes back on the provider's top-level redirect to the callback.
    res.cookie(FLOW_COOKIE, sealFlow(flow, this.settings.secret), { httpOnly: true, secure: this.cookies.secure, sameSite: "lax", path: "/api/v1/auth", maxAge: 10 * 60_000 });
    return res.redirect(302, url);
  }

  @Get(":provider/callback")
  async callback(@Param("provider") id: string, @Req() req: AuthedRequest, @Res() res: Response) {
    const flow = openFlow(readCookie(req, FLOW_COOKIE), this.settings.secret);
    res.clearCookie(FLOW_COOKIE, { path: "/api/v1/auth" });
    const back = (params: Record<string, string>) => {
      const u = new URL(flow?.redirect ?? this.settings.webUrl);
      for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
      return res.redirect(302, u.toString());
    };
    // "Connect a GitHub account" returns through the same callback address, so one OAuth app serves both.
    if (id === "github" && flow?.provider === CONNECT_PROVIDER) {
      if (!this.githubConnect) return back({ github_error: "GitHub is not set up on this instance" });
      try {
        await this.githubConnect.complete(flow, new URL(req.originalUrl, this.settings.apiBase.replace(/\/api\/?$/, "/")));
        return back({ github: "connected" });
      } catch (err) {
        return back({ github_error: err instanceof Error ? err.message : "connecting GitHub failed" });
      }
    }
    const provider = this.providers.get(id);
    if (!provider || !flow || flow.provider !== id) return back({ login_error: "sign-in expired, please try again" });
    try {
      const callbackUrl = new URL(req.originalUrl, this.settings.apiBase.replace(/\/api\/?$/, "/"));
      const identity = await provider.callback({ callbackUrl, state: flow.state, codeVerifier: flow.verifier, redirectUri: this.redirectUri(id) });
      const r = await this.auth.loginWithIdentity(identity, req.headers["user-agent"] ?? null, flow.mayBeFirst === true);
      setSessionCookies(res, this.cookies, r.token, randomBytes(24).toString("base64url"), r.expiresAt);
      return back({ login: "ok" });
    } catch (err) {
      return back({ login_error: err instanceof Error ? err.message : "sign-in failed" });
    }
  }

  private redirectUri(id: string) {
    return `${this.settings.apiBase}/v1/auth/${id}/callback`;
  }

  /** Only the web app's own origins are allowed as return targets (no open redirect). */
  private safeRedirect(redirect: string | undefined): string {
    return safeRedirect(this.settings, redirect);
  }
}

/** Only the web app's own origins are allowed as return targets (no open redirect). */
export function safeRedirect(settings: SigninSettings, redirect: string | undefined): string {
  if (!redirect) return settings.webUrl;
  try {
    const target = new URL(redirect);
    const allowed = [settings.webUrl, ...settings.allowedOrigins].map((u) => new URL(u).origin);
    return allowed.includes(target.origin) ? target.toString() : settings.webUrl;
  } catch {
    return settings.webUrl;
  }
}
