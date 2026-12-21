// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from "node:crypto";
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, Res } from "@nestjs/common";
import type { AuthService, SessionId } from "@quarterdeck/core";
import type { Response } from "express";
import { z } from "zod";
import { currentUser, Public, type AuthedRequest } from "../http/auth.guard";
import { clearSessionCookies, CSRF_COOKIE, readCookie, SESSION_COOKIE, setSessionCookies, type CookiePolicy } from "../http/cookies";
import { parse } from "../http/validate";
import type { LoginProvider } from "../auth/login-providers";
import { AUTH, COOKIE_POLICY, LOGIN_PROVIDERS, LOCAL_ENABLED } from "../tokens";

const Register = z.object({ email: z.string(), name: z.string(), password: z.string(), timezone: z.string().max(64).optional() });
const Login = z.object({ email: z.string(), password: z.string() });

@Controller("api/v1")
export class AuthController {
  constructor(
    @Inject(AUTH) private readonly auth: AuthService,
    @Inject(COOKIE_POLICY) private readonly cookies: CookiePolicy,
    @Inject(LOGIN_PROVIDERS) private readonly providers: Map<string, LoginProvider>,
    @Inject(LOCAL_ENABLED) private readonly localEnabled: boolean,
  ) {}

  @Public()
  @Get("auth/status")
  async status(@Req() req: AuthedRequest) {
    // The web app may run on another origin and cannot read the API's cookies, so the CSRF token is also returned here.
    return {
      signedIn: !!req.qd,
      signupOpen: await this.auth.signupOpen(),
      methods: [
        ...(this.localEnabled ? [{ id: "local", label: "E-Mail" }] : []),
        ...[...this.providers.values()].map((p) => ({ id: p.id, label: p.label })),
      ],
      user: req.qd?.user ?? null,
      csrfToken: req.qd ? (readCookie(req, CSRF_COOKIE) ?? null) : null,
    };
  }

  @Public()
  @Post("auth/register")
  async register(@Body() body: unknown, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const input = parse(Register, body);
    await this.auth.register(input);
    return this.startSession(input.email, input.password, req, res);
  }

  @Public()
  @Post("auth/login")
  @HttpCode(200)
  login(@Body() body: unknown, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const input = parse(Login, body);
    return this.startSession(input.email, input.password, req, res);
  }

  @Public()
  @Post("auth/logout")
  @HttpCode(204)
  async logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(readCookie(req, SESSION_COOKIE));
    clearSessionCookies(res, this.cookies);
  }

  @Get("me")
  me(@Req() req: AuthedRequest) {
    return currentUser(req);
  }

  @Get("me/sessions")
  async sessions(@Req() req: AuthedRequest) {
    const user = currentUser(req);
    const list = await this.auth.listSessions(user.id);
    return list.map((s) => ({ id: s.id, userAgent: s.userAgent, createdAt: s.createdAt, expiresAt: s.expiresAt, current: s.id === req.qd?.session?.id }));
  }

  @Delete("me/sessions/:id")
  @HttpCode(204)
  async revoke(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.auth.revokeSession(currentUser(req).id, id as SessionId);
  }

  private async startSession(email: string, password: string, req: AuthedRequest, res: Response) {
    const r = await this.auth.login(email, password, req.headers["user-agent"] ?? null);
    const csrf = randomBytes(24).toString("base64url");
    setSessionCookies(res, this.cookies, r.token, csrf, r.expiresAt);
    return { user: r.user, csrfToken: csrf };
  }
}
