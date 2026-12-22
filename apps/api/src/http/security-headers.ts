// SPDX-License-Identifier: AGPL-3.0-only
import type { NextFunction, Request, Response } from "express";

/** Headers every response carries. HSTS only when the instance is served over https. */
export function securityHeaders(https: boolean) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("x-frame-options", "DENY");
    res.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()");
    res.setHeader("cross-origin-opener-policy", "same-origin");
    if (https) res.setHeader("strict-transport-security", "max-age=15552000");
    next();
  };
}

/**
 * Policy for the pages of the web app: only its own scripts and styles run, it talks only to the server it came from (or the API address the operator set),
 * and it cannot be framed. Inline styles stay allowed because the app sets a few style attributes.
 */
export const appContentSecurityPolicy = (apiOrigin?: string) => [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self'",
  `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ""}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join("; ");
