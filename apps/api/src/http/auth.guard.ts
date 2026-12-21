// SPDX-License-Identifier: AGPL-3.0-only
import { timingSafeEqual } from "node:crypto";
import { CanActivate, ExecutionContext, HttpException, Inject, Injectable, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { ApiTokenService, AuthService, PublicApiToken, PublicUser, Session } from "@quarterdeck/core";
import type { Request } from "express";
import { API_TOKENS, AUTH } from "../tokens";
import { CSRF_COOKIE, CSRF_HEADER, readCookie, SESSION_COOKIE } from "./cookies";

export const PUBLIC = "qd:public";
/** Marks a route that works without a session (login, register, meta, health). */
export const Public = () => SetMetadata(PUBLIC, true);

export interface AuthedRequest extends Request {
  /** `session` is set for browser sign-ins, `token` for personal access tokens; never both. */
  qd?: { user: PublicUser; session: Session | null; token?: PublicApiToken };
}

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** Every route needs a session unless marked @Public; changing requests also need the CSRF token. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AUTH) private readonly auth: AuthService,
    @Inject(API_TOKENS) private readonly tokens: ApiTokenService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const bearer = bearerToken(req);
    if (bearer !== null) {
      // A token never rides on cookies, so there is nothing for CSRF to protect and no cookie is looked at.
      const found = await this.tokens.authenticate(bearer);
      if (found) req.qd = { user: found.user, session: null, token: found.token };
      if (isPublic) return true;
      if (!found) throw new HttpException({ error: "Unauthorized", message: "the token is unknown, expired or was revoked" }, 401);
      const allowed = tokenMayUse(found.token.scope, req.path, req.method);
      if (!allowed) throw new HttpException({ error: "Forbidden", message: `a token with scope "${found.token.scope}" cannot use this endpoint` }, 403);
      return true;
    }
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

/** The token of "Authorization: Bearer <token>", or null when the header is absent or of another kind. */
export function bearerToken(req: Request): string | null {
  const h = req.headers.authorization;
  if (typeof h !== "string") return null;
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  return m ? m[1]! : null;
}

/** What a token may reach. Managing sign-in and tokens is for a browser session only. */
export function tokenMayUse(scope: string, path: string, method = "GET"): boolean {
  const p = path.replace(/\/+$/, "");
  const under = (prefix: string) => p === prefix || p.startsWith(`${prefix}/`);
  if (under("/api/v1/tokens") || under("/api/v1/settings") || under("/api/v1/auth") || under("/api/v1/me/sessions")) return false;
  if (under("/api/v1/me") && !SAFE.has(method)) return false;
  return scope === "full" || (scope === "skills" && under("/api/v1/skills"));
}

export function currentUser(req: AuthedRequest): PublicUser {
  if (!req.qd) throw new HttpException({ error: "Unauthorized" }, 401);
  return req.qd.user;
}
