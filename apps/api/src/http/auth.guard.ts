// SPDX-License-Identifier: AGPL-3.0-only
import { timingSafeEqual } from "node:crypto";
import { CanActivate, ExecutionContext, HttpException, Inject, Injectable, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { ApiTokenScope, ApiTokenService, AuthService, PublicApiToken, PublicUser, Session } from "@quarterstack/core";
import type { Request } from "express";
import { API_TOKENS, AUTH, SIGNIN_SETTINGS } from "../tokens";
import { CSRF_COOKIE, CSRF_HEADER, readCookie, SESSION_COOKIE } from "./cookies";

export const PUBLIC = "qs:public";
/** Marks a route that works without a session (login, register, meta, health). */
export const Public = () => SetMetadata(PUBLIC, true);

const SESSION_ONLY = "qs:session-only";
/** Marks what only a signed-in browser may do, never an access token: sign-in, account, tokens, settings. */
export const SessionOnly = () => SetMetadata(SESSION_ONLY, true);

const TOKEN_SCOPE = "qs:token-scope";
/** Opens routes to tokens of a narrow scope. Without it only "full" tokens get in. */
export const TokenScope = (scope: ApiTokenScope) => SetMetadata(TOKEN_SCOPE, scope);

const RECENT = "qs:recent-confirmation";
/** The person must have signed in or given the password in this session a short while ago. Implies @SessionOnly. */
export const RecentConfirmation = () => SetMetadata(RECENT, true);
export const CONFIRMATION_MINUTES = 10;

export interface AuthedRequest extends Request {
  /** `session` is set for browser sign-ins, `token` for personal access tokens; never both. */
  qs?: { user: PublicUser; session: Session | null; token?: PublicApiToken };
}

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** Every route needs a session unless marked @Public; changing requests also need the CSRF token. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AUTH) private readonly auth: AuthService,
    @Inject(API_TOKENS) private readonly tokens: ApiTokenService,
    @Inject(SIGNIN_SETTINGS) signin: { allowedOrigins: string[] },
  ) {
    this.origins = new Set(signin.allowedOrigins.map((o) => new URL(o).origin));
  }

  private readonly origins: Set<string>;

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const mark = <T = boolean>(key: string) => this.reflector.getAllAndOverride<T | undefined>(key, [ctx.getHandler(), ctx.getClass()]);
    const isPublic = mark(PUBLIC);
    const bearer = bearerToken(req);
    if (bearer !== null) {
      // A token never rides on cookies, so there is nothing for CSRF to protect and no cookie is looked at.
      const found = await this.tokens.authenticate(bearer);
      if (found) req.qs = { user: found.user, session: null, token: found.token };
      if (isPublic) return true;
      if (!found) throw new HttpException({ error: "Unauthorized", message: "the token is unknown, expired or was revoked" }, 401);
      // Decided by what the route is, not by how its path was written: paths are matched more loosely than they look.
      const scope = mark<ApiTokenScope>(TOKEN_SCOPE);
      const allowed = !mark(SESSION_ONLY) && !mark(RECENT) && (found.token.scope === "full" || found.token.scope === scope);
      if (!allowed) throw new HttpException({ error: "Forbidden", message: `a token with scope "${found.token.scope}" cannot use this endpoint` }, 403);
      return true;
    }
    // Sign-in and sign-out have no CSRF token yet, so another site must be recognised by its origin.
    if (!SAFE.has(req.method) && !this.sameSite(req)) throw new HttpException({ error: "Forbidden", message: "this request came from another website" }, 403);
    const found = await this.auth.authenticate(readCookie(req, SESSION_COOKIE));
    if (found) req.qs = found;
    if (isPublic) return true;
    if (!found) throw new HttpException({ error: "Unauthorized", message: "sign in first" }, 401);
    if (!SAFE.has(req.method)) {
      const cookie = readCookie(req, CSRF_COOKIE) ?? "";
      const header = String(req.headers[CSRF_HEADER] ?? "");
      const ok = cookie.length > 0 && cookie.length === header.length && timingSafeEqual(Buffer.from(cookie), Buffer.from(header));
      if (!ok) throw new HttpException({ error: "Forbidden", message: "missing or wrong CSRF token" }, 403);
    }
    if (mark(RECENT) && Date.now() - (found.session.confirmedAt?.getTime() ?? 0) > CONFIRMATION_MINUTES * 60_000) {
      throw new HttpException({ error: "Confirmation required", message: "enter your password again to do this" }, 403);
    }
    return true;
  }

  /** Browsers send Origin with every changing request. Programs do not; they carry no cookies of a person either. */
  private sameSite(req: Request): boolean {
    const origin = req.headers.origin;
    if (origin === undefined || this.origins.has(origin)) return true;
    try {
      return new URL(origin).host === req.headers.host;
    } catch {
      return false; // "null" and other nonsense
    }
  }
}

/** The token of "Authorization: Bearer <token>", or null when the header is absent or of another kind. */
export function bearerToken(req: Request): string | null {
  const h = req.headers.authorization;
  if (typeof h !== "string") return null;
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  return m ? m[1]! : null;
}

export function currentUser(req: AuthedRequest): PublicUser {
  if (!req.qs) throw new HttpException({ error: "Unauthorized" }, 401);
  return req.qs.user;
}
