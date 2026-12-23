// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, HttpCode, Inject, Patch, Post, Query, Req, Res } from "@nestjs/common";
import { isTimeZone, localMoment, renderNotificationMail, RESET_MINUTES, type AccountService, type Mailer } from "@quarterstack/core";
import type { PersonExport } from "@quarterstack/db";
import type { UserId } from "@quarterstack/core";
import type { Response } from "express";
import { z } from "zod";
import { currentUser, Public, SessionOnly, type AuthedRequest } from "../http/auth.guard";
import { clearSessionCookies, type CookiePolicy } from "../http/cookies";
import type { FailureLimiter } from "../http/rate-limit";
import { parse } from "../http/validate";
import type { AppLogger } from "../logger";
import type { Background } from "../http/background";
import { personZip } from "../person-export";
import { VERSION } from "../runtime";
import { ACCOUNT, ACCOUNT_MAIL, BACKGROUND, COOKIE_POLICY, LOGGER, LOGIN_LIMITER, PERSON_EXPORT } from "../tokens";

export interface AccountMail {
  mailer: Mailer;
  /** False with MAIL_DRIVER=log: then only an operator can create reset links (qs user reset-link). */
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
const Confirm = z.object({ password: z.string().max(1000) });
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
    @Inject(BACKGROUND) private readonly background: Background,
    @Inject(PERSON_EXPORT) private readonly exportPerson: (id: UserId) => Promise<PersonExport>,
  ) {}

  /** Every place that takes the password of a signed-in person counts wrong ones together, so a stolen session cannot guess it. */
  private async withPassword<T>(req: AuthedRequest, action: () => Promise<T>): Promise<T> {
    const key = `password:${currentUser(req).id}`;
    this.limiter.assertAllowed(key);
    try {
      const result = await action();
      this.limiter.reset(key);
      return result;
    } catch (e) {
      this.limiter.fail(key);
      throw e;
    }
  }

  @Get("me")
  me(@Req() req: AuthedRequest) {
    return this.accounts.profile(currentUser(req).id);
  }

  @SessionOnly()
  @Patch("me")
  update(@Req() req: AuthedRequest, @Body() body: unknown) {
    const change = parse(Change, body);
    const run = () => this.accounts.update(currentUser(req).id, change);
    return change.currentPassword === undefined ? run() : this.withPassword(req, run);
  }

  /** The password again. Settings and new access tokens ask for this when the sign-in is a while ago. */
  @SessionOnly()
  @Post("me/confirm")
  @HttpCode(204)
  async confirmIdentity(@Req() req: AuthedRequest, @Body() body: unknown) {
    const { password } = parse(Confirm, body);
    await this.withPassword(req, () => this.accounts.confirm(currentUser(req).id, req.qs!.session!.id, password));
  }

  /** Everything that belongs to the signed-in person as one zip, without secrets. */
  @SessionOnly()
  @Get("me/export")
  async export(@Req() req: AuthedRequest, @Res() res: Response, @Query("language") language?: string) {
    const user = currentUser(req);
    const at = new Date();
    const zip = personZip(await this.exportPerson(user.id), { version: VERSION, at, language: language === "de" ? "de" : "en" });
    res.status(200).set({ "content-type": "application/zip", "content-disposition": `attachment; filename="quarterstack-${localMoment(at, isTimeZone(user.timezone) ? user.timezone : "UTC").date}.zip"`, "x-content-type-options": "nosniff", "cache-control": "no-store" }).send(Buffer.from(zip));
  }

  @SessionOnly()
  @Post("me/password")
  @HttpCode(204)
  async password(@Req() req: AuthedRequest, @Body() body: unknown) {
    const input = parse(Password, body);
    await this.withPassword(req, () => this.accounts.changePassword(currentUser(req).id, input.currentPassword, input.password, req.qs?.session?.id));
  }

  @SessionOnly()
  @Delete("me")
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const input = parse(Remove, body);
    await this.withPassword(req, () => this.accounts.delete(currentUser(req).id, input));
    clearSessionCookies(res, this.cookies);
  }

  /** Always answers 202 in the same time, whether the address has an account or not. */
  @Public()
  @Post("auth/password-reset")
  @HttpCode(202)
  async forgot(@Req() req: AuthedRequest, @Body() body: unknown) {
    const { email } = parse(Forgot, body);
    const address = `reset:${req.ip ?? "unknown"}`;
    this.limiter.assertAllowed(address);
    this.limiter.fail(address);
    if (!this.mail.sends) return {};
    await this.background(() => this.sendReset(email));
    return {};
  }

  private async sendReset(email: string): Promise<void> {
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
