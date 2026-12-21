// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, HttpCode, Inject, Patch, Post, Req, Res } from "@nestjs/common";
import { renderNotificationMail, RESET_MINUTES, type AccountService, type Mailer } from "@quarterdeck/core";
import type { Response } from "express";
import { z } from "zod";
import { currentUser, Public, type AuthedRequest } from "../http/auth.guard";
import { clearSessionCookies, type CookiePolicy } from "../http/cookies";
import type { FailureLimiter } from "../http/rate-limit";
import { parse } from "../http/validate";
import type { AppLogger } from "../logger";
import { ACCOUNT, ACCOUNT_MAIL, COOKIE_POLICY, LOGGER, LOGIN_LIMITER } from "../tokens";

export interface AccountMail {
  mailer: Mailer;
  /** False with MAIL_DRIVER=log: then only an operator can create reset links (qd user reset-link). */
  sends: boolean;
  language: "en" | "de";
  webUrl: string;
}

const Change = z.object({
  name: z.string().optional(),
  email: z.string().max(320).optional(),
  timezone: z.string().max(64).optional(),
  language: z.enum(["en", "de"]).nullable().optional(),
  currentPassword: z.string().max(1000).optional(),
});
const Password = z.object({ currentPassword: z.string().max(1000), password: z.string().max(1000) });
const Forgot = z.object({ email: z.string().max(320) });
const Reset = z.object({ token: z.string().max(200), password: z.string().max(1000) });
const Remove = z.object({ email: z.string().max(320), password: z.string().max(1000).optional() });

@Controller("api/v1")
export class AccountController {
  constructor(
    @Inject(ACCOUNT) private readonly accounts: AccountService,
    @Inject(ACCOUNT_MAIL) private readonly mail: AccountMail,
    @Inject(COOKIE_POLICY) private readonly cookies: CookiePolicy,
    @Inject(LOGIN_LIMITER) private readonly limiter: FailureLimiter,
    @Inject(LOGGER) private readonly log: AppLogger,
  ) {}

  @Get("me")
  me(@Req() req: AuthedRequest) {
    return this.accounts.profile(currentUser(req).id);
  }

  @Patch("me")
  update(@Req() req: AuthedRequest, @Body() body: unknown) {
    return this.accounts.update(currentUser(req).id, parse(Change, body));
  }

  @Post("me/password")
  @HttpCode(204)
  async password(@Req() req: AuthedRequest, @Body() body: unknown) {
    const input = parse(Password, body);
    const user = currentUser(req);
    const key = `password:${user.id}`;
    this.limiter.assertAllowed(key);
    try {
      await this.accounts.changePassword(user.id, input.currentPassword, input.password, req.qd?.session?.id);
      this.limiter.reset(key);
    } catch (e) {
      this.limiter.fail(key);
      throw e;
    }
  }

  @Delete("me")
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    await this.accounts.delete(currentUser(req).id, parse(Remove, body));
    clearSessionCookies(res, this.cookies);
  }

  /** Always answers 202, whether the address has an account or not. */
  @Public()
  @Post("auth/password-reset")
  @HttpCode(202)
  async forgot(@Req() req: AuthedRequest, @Body() body: unknown) {
    const { email } = parse(Forgot, body);
    const address = `reset:${req.ip ?? "unknown"}`;
    this.limiter.assertAllowed(address);
    this.limiter.fail(address);
    if (!this.mail.sends) return {};
    const found = await this.accounts.createReset(email);
    if (found) {
      const language = found.user.language ?? this.mail.language;
      const de = language === "de";
      const message = renderNotificationMail(
        found.user.email,
        found.user.name,
        {
          title: de ? "Passwort zurücksetzen" : "Reset your password",
          body: de ? `Der Link gilt ${RESET_MINUTES} Minuten und funktioniert einmal. Wenn du das nicht warst, ignoriere diese Nachricht.` : `The link is valid for ${RESET_MINUTES} minutes and works once. If this was not you, ignore this message.`,
          link: `${this.mail.webUrl.replace(/\/+$/, "")}/reset?token=${found.token}`,
        },
        language,
        null,
      );
      // A broken mail server must not reveal which addresses exist.
      await this.mail.mailer.send(message).catch((e) => this.log.warn({ err: e instanceof Error ? e.message : String(e) }, "password reset mail failed"));
    }
    return {};
  }

  @Public()
  @Post("auth/password-reset/confirm")
  @HttpCode(204)
  async confirm(@Req() req: AuthedRequest, @Body() body: unknown) {
    const input = parse(Reset, body);
    const address = `reset-confirm:${req.ip ?? "unknown"}`;
    this.limiter.assertAllowed(address, 2);
    try {
      await this.accounts.reset(input.token, input.password);
    } catch (e) {
      this.limiter.fail(address);
      throw e;
    }
  }
}
