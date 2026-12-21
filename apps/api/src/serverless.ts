// SPDX-License-Identifier: AGPL-3.0-only
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Express } from "express";
import { bootstrap } from "./bootstrap";

/**
 * Generic serverless entry: a plain Node (req, res) handler. Platforms that run Node HTTP handlers
 * (Vercel today; others through their Node adapters) wrap this. The Nest application is built once
 * per instance and reused. Configuration comes from the platform's environment variables; there is
 * no writable quarterdeck.env on serverless platforms.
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

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const app = await instance();
    app(req as never, res as never);
  } catch (err) {
    res.statusCode = 503;
    res.setHeader("content-type", "application/problem+json");
    res.end(JSON.stringify({ type: "about:blank", title: "Service Unavailable", status: 503, detail: err instanceof Error ? err.message : "startup failed" }));
  }
}
