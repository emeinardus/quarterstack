// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from "node:crypto";
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, Res } from "@nestjs/common";
import type { AccountService, AuthService, SessionId } from "@quarterstack/core";
import type { Response } from "express";
import { z } from "zod";
import { currentUser, Public, SessionOnly, type AuthedRequest } from "../http/auth.guard";
import { clearSessionCookies, CSRF_COOKIE, readCookie, SESSION_COOKIE, setSessionCookies, type CookiePolicy } from "../http/cookies";
import { parse } from "../http/validate";
import type { FailureLimiter } from "../http/rate-limit";
import type { LoginProvider } from "../auth/login-providers";
import type { AccountMail } from "./account.controller";
import { ACCOUNT, ACCOUNT_MAIL, AUTH, COOKIE_POLICY, LOGIN_LIMITER, LOGIN_PROVIDERS, LOCAL_ENABLED } from "../tokens";

const Register = z.object({ email: z.string(), name: z.string(), password: z.string(), timezone: z.string().max(64).optional(), setupCode: z.string().max(40).optional() });
const Login = z.object({ email: z.string(), password: z.string() });

@Controller("api/v1")
export class AuthController {
  constructor(
    @Inject(AUTH) private readonly auth: AuthService,
    @Inject(COOKIE_POLICY) private readonly cookies: CookiePolicy,
    @Inject(LOGIN_PROVIDERS) private readonly providers: Map<string, LoginProvider>,
    @Inject(LOCAL_ENABLED) private readonly localEnabled: boolean,
    @Inject(ACCOUNT_MAIL) private readonly mail: AccountMail,
    @Inject(ACCOUNT) private readonly accounts: AccountService,
    @Inject(LOGIN_LIMITER) private readonly limiter: FailureLimiter,
  ) {}

  @Public()
  @Get("auth/status")
  async status(@Req() req: AuthedRequest) {
    // The web app may run on another origin and cannot read the API's cookies, so the CSRF token is also returned here.
    return {
      signedIn: !!req.qs,
      signupOpen: await this.auth.signupOpen(),
      /** The first account needs the setup code. */
      firstAccount: await this.auth.firstAccount(),
      methods: [
        ...(this.localEnabled ? [{ id: "local", label: "E-Mail" }] : []),
        ...[...this.providers.values()].map((p) => ({ id: p.id, label: p.label })),
      ],
      user: req.qs?.user ?? null,
      language: req.qs ? (await this.accounts.profile(req.qs.user.id)).language : null,
      passwordReset: this.localEnabled ? (this.mail.sends ? "email" : "operator") : null,
      csrfToken: req.qs ? (readCookie(req, CSRF_COOKIE) ?? null) : null,
    };
  }

  @Public()
  @Post("auth/register")
  async register(@Body() body: unknown, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const input = parse(Register, body);
    if (await this.auth.firstAccount()) {
      const key = `setup-code:${req.ip ?? "unknown"}`;
      this.limiter.assertAllowed(key);
      if (!this.auth.isFirstAccountCode(input.setupCode)) this.limiter.fail(key);
    }
    await this.auth.register(input);
    return this.startSession(input.email, input.password, req, res);
  }

  @Public()
  @Post("auth/login")
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const input = parse(Login, body);
    // Failures count per account and per address; an address may fail five times as often, so one office network is not locked out by a single typo-prone person.
    const account = `account:${input.email.trim().toLowerCase()}`;
    const address = `address:${req.ip ?? "unknown"}`;
    try {
      this.limiter.assertAllowed(account);
      this.limiter.assertAllowed(address, 5);
    } catch (e) {
      res.setHeader("retry-after", "900");
      throw e;
    }
    try {
      const result = await this.startSession(input.email, input.password, req, res);
      this.limiter.reset(account);
      return result;
    } catch (e) {
      this.limiter.fail(account);
      this.limiter.fail(address);
      throw e;
    }
  }

  @Public()
  @Post("auth/logout")
  @HttpCode(204)
  async logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(readCookie(req, SESSION_COOKIE));
    clearSessionCookies(res, this.cookies);
  }

  @SessionOnly()
  @Get("me/sessions")
  async sessions(@Req() req: AuthedRequest) {
    const user = currentUser(req);
    const list = await this.auth.listSessions(user.id);
    return list.map((s) => ({ id: s.id, userAgent: s.userAgent, createdAt: s.createdAt, expiresAt: s.expiresAt, current: s.id === req.qs?.session?.id }));
  }

  @SessionOnly()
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
