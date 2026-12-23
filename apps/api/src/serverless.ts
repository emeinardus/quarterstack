// SPDX-License-Identifier: AGPL-3.0-only
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Express } from "express";
import { bootstrap } from "./bootstrap";

/**
 * Generic serverless entry: a plain Node (req, res) handler. Platforms that run Node HTTP handlers
 * (through a thin platform template, see deploy/) wrap this. The Nest application is built once
 * per instance and reused. Configuration comes from the platform's environment variables; there is
 * no writable quarterstack.env on serverless platforms.
 */
let ready: Promise<Express> | null = null;

function instance(): Promise<Express> {
  ready ??= bootstrap({ platformOwnsEnv: true }).then(async ({ app }) => {
    await app.init();
    return app.getHttpAdapter().getInstance() as Express;
  });
  ready.catch(() => (ready = null)); // retry on the next request after a failed cold start
  return ready;
}

/** The platform would cut the request off without a word a little later. */
const tooSlow = () => new Promise<never>((_r, reject) => setTimeout(() => reject(new Error("The server is still starting. Please try again in a moment.")), 25_000).unref());

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const app = await Promise.race([instance(), tooSlow()]);
    app(req as never, res as never);
  } catch (err) {
    const origin = req.headers.origin;
    if (origin && (process.env.CORS_ORIGINS ?? "").split(",").some((o) => o.trim() === origin)) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("access-control-allow-credentials", "true");
      res.setHeader("vary", "Origin");
    }
    res.setHeader("retry-after", "2");
    res.statusCode = 503;
    res.setHeader("content-type", "application/problem+json");
    res.end(JSON.stringify({ type: "about:blank", title: "Service Unavailable", status: 503, detail: err instanceof Error ? err.message : "startup failed" }));
  }
}
