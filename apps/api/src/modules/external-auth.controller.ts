// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from "node:crypto";
import { Controller, Get, Inject, Param, Query, Req, Res } from "@nestjs/common";
import type { AuthService } from "@quarterdeck/core";
import type { Response } from "express";
import { FLOW_COOKIE, newFlow, openFlow, sealFlow } from "../auth/flow-cookie";
import type { LoginProvider } from "../auth/login-providers";
import { Public, type AuthedRequest } from "../http/auth.guard";
import { readCookie, setSessionCookies, type CookiePolicy } from "../http/cookies";
import { AUTH, COOKIE_POLICY, LOGIN_PROVIDERS, SIGNIN_SETTINGS } from "../tokens";

export interface SigninSettings {
  /** Base URL of the API, e.g. https://api.example.org/api */
  apiBase: string;
  /** Where the web app runs; sign-in returns there. */
  webUrl: string;
  /** Other allowed origins of the web app (CORS_ORIGINS). */
  allowedOrigins: string[];
  secret: string;
}

/** Start and callback for external sign-in providers. The result is a normal Quarterdeck session. */
@Public()
@Controller("api/v1/auth")
export class ExternalAuthController {
  constructor(
    @Inject(AUTH) private readonly auth: AuthService,
    @Inject(LOGIN_PROVIDERS) private readonly providers: Map<string, LoginProvider>,
    @Inject(SIGNIN_SETTINGS) private readonly settings: SigninSettings,
    @Inject(COOKIE_POLICY) private readonly cookies: CookiePolicy,
  ) {}

  @Get(":provider/start")
  async start(@Param("provider") id: string, @Query("redirect") redirect: string | undefined, @Res() res: Response) {
    const provider = this.providers.get(id);
    if (!provider) return res.status(404).type("application/problem+json").json({ type: "about:blank", title: "Not Found", status: 404, detail: "sign-in method not enabled" });
    const flow = newFlow(id, this.safeRedirect(redirect));
    const url = await provider.authorizationUrl({ state: flow.state, codeVerifier: flow.verifier, redirectUri: this.redirectUri(id) });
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
    const provider = this.providers.get(id);
    if (!provider || !flow || flow.provider !== id) return back({ login_error: "sign-in expired, please try again" });
    try {
      const callbackUrl = new URL(req.originalUrl, this.settings.apiBase.replace(/\/api\/?$/, "/"));
      const identity = await provider.callback({ callbackUrl, state: flow.state, codeVerifier: flow.verifier, redirectUri: this.redirectUri(id) });
      const r = await this.auth.loginWithIdentity(identity, req.headers["user-agent"] ?? null);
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
    if (!redirect) return this.settings.webUrl;
    try {
      const target = new URL(redirect);
      const allowed = [this.settings.webUrl, ...this.settings.allowedOrigins].map((u) => new URL(u).origin);
      return allowed.includes(target.origin) ? target.toString() : this.settings.webUrl;
    } catch {
      return this.settings.webUrl;
    }
  }
}
