// SPDX-License-Identifier: AGPL-3.0-only
import type { Request, Response } from "express";

export const SESSION_COOKIE = "qd_session";
export const CSRF_COOKIE = "qd_csrf";
export const CSRF_HEADER = "x-csrf-token";

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export interface CookiePolicy {
  secure: boolean;
  /** "none" when the web app runs on another site than the API (needs Secure). */
  sameSite: "lax" | "none";
}

/** Derives cookie attributes from where the instance runs. */
export function cookiePolicy(publicUrl: string, corsOrigins: string): CookiePolicy {
  const secure = publicUrl.startsWith("https://");
  const crossSite = corsOrigins.split(",").map((s) => s.trim()).filter(Boolean).length > 0;
  return { secure: secure || crossSite, sameSite: crossSite ? "none" : "lax" };
}

export function setSessionCookies(res: Response, policy: CookiePolicy, token: string, csrf: string, expires: Date) {
  const base = { secure: policy.secure, sameSite: policy.sameSite, path: "/", expires } as const;
  res.cookie(SESSION_COOKIE, token, { ...base, httpOnly: true });
  // Readable by the web app, which echoes it in the X-CSRF-Token header (double-submit).
  res.cookie(CSRF_COOKIE, csrf, { ...base, httpOnly: false });
}

export function clearSessionCookies(res: Response, policy: CookiePolicy) {
  const base = { secure: policy.secure, sameSite: policy.sameSite, path: "/" } as const;
  res.clearCookie(SESSION_COOKIE, { ...base, httpOnly: true });
  res.clearCookie(CSRF_COOKIE, base);
}
