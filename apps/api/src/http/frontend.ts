// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync } from "node:fs";
import { join } from "node:path";
import express, { type Express } from "express";
import type { Runtime } from "../runtime";
import { publicMeta } from "./meta.controller";
import { appContentSecurityPolicy } from "./security-headers";

/** Serves the built web app and its runtime config.json. The web bundle has no build-time environment. */
export function mountFrontend(app: Express, runtime: Runtime) {
  app.get("/config.json", (_req, res) => {
    // Relative unless the API lives elsewhere: the same server is often opened as localhost and as an address in the network.
    const base = runtime.mode === "ready" ? (runtime.config.QS_API_URL ?? "/api") : "/api";
    res.json({ apiUrl: base, ...publicMeta(runtime) });
  });

  const dir = runtime.webDir;
  if (!dir || !existsSync(join(dir, "index.html"))) return;
  // An API address of its own (QS_API_URL) has to be reachable from the page.
  const policy = appContentSecurityPolicy(runtime.mode === "ready" && runtime.config.QS_API_URL ? new URL(runtime.config.QS_API_URL).origin : undefined);
  const csp = (res: express.Response) => res.setHeader("content-security-policy", policy);
  app.use(express.static(dir, { index: false, maxAge: "1h", setHeaders: (res, path) => path.endsWith(".html") && csp(res) }));
  app.get(/^(?!\/api\/|\/healthz|\/readyz).*/, (_req, res) => {
    csp(res);
    res.sendFile(join(dir, "index.html"));
  });
}
