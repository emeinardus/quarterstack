// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync } from "node:fs";
import { join } from "node:path";
import express, { type Express } from "express";
import type { Runtime } from "../runtime";
import { publicMeta } from "./meta.controller";

/** Serves the built web app and its runtime config.json. The web bundle has no build-time environment. */
export function mountFrontend(app: Express, runtime: Runtime) {
  app.get("/config.json", (_req, res) => {
    const base = runtime.mode === "ready" ? (runtime.config.QD_API_URL ?? runtime.config.QD_PUBLIC_URL + "/api") : "/api";
    res.json({ apiUrl: base, ...publicMeta(runtime) });
  });

  const dir = runtime.webDir;
  if (!dir || !existsSync(join(dir, "index.html"))) return;
  app.use(express.static(dir, { index: false, maxAge: "1h" }));
  app.get(/^(?!\/api\/|\/healthz|\/readyz).*/, (_req, res) => res.sendFile(join(dir, "index.html")));
}
