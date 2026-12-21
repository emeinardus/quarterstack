// SPDX-License-Identifier: AGPL-3.0-only
import { timingSafeEqual } from "node:crypto";
import { CanActivate, ExecutionContext, HttpException, Inject, Injectable, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { AuthService, PublicUser, Session } from "@quarterdeck/core";
import type { Request } from "express";
import { AUTH } from "../tokens";
import { CSRF_COOKIE, CSRF_HEADER, readCookie, SESSION_COOKIE } from "./cookies";

export const PUBLIC = "qd:public";
/** Marks a route that works without a session (login, register, meta, health). */
export const Public = () => SetMetadata(PUBLIC, true);

export interface AuthedRequest extends Request {
  qd?: { user: PublicUser; session: Session };
}

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** Every route needs a session unless marked @Public; changing requests also need the CSRF token. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AUTH) private readonly auth: AuthService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const found = await this.auth.authenticate(readCookie(req, SESSION_COOKIE));
    if (found) req.qd = found;
    if (isPublic) return true;
    if (!found) throw new HttpException({ error: "Unauthorized", message: "sign in first" }, 401);
    if (!SAFE.has(req.method)) {
      const cookie = readCookie(req, CSRF_COOKIE) ?? "";
      const header = String(req.headers[CSRF_HEADER] ?? "");
      const ok = cookie.length > 0 && cookie.length === header.length && timingSafeEqual(Buffer.from(cookie), Buffer.from(header));
      if (!ok) throw new HttpException({ error: "Forbidden", message: "missing or wrong CSRF token" }, 403);
    }
    return true;
  }
}

export function currentUser(req: AuthedRequest): PublicUser {
  if (!req.qd) throw new HttpException({ error: "Unauthorized" }, 401);
  return req.qd.user;
}
