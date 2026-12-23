import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { configSchema, generateInstanceSecrets } from "@quarterstack/config";
import { createDb, migrateToLatest } from "@quarterstack/db";
import { firstAccountCode, type PasswordHasher } from "@quarterstack/core";
import { SIGNIN_SETTINGS } from "../src/tokens";
import { createApp, type AppDeps } from "../src/create-app";
import { createLogger } from "../src/logger";

// Plain hasher keeps the tests fast; production uses Argon2id.
const fakeHasher: PasswordHasher = { hash: async (p) => `plain:${p}`, verify: async (h, p) => h === `plain:${p}` };

export async function readyApp(signup: "first-user" | "open" | "closed" = "first-user", extra: { deps?: Partial<AppDeps>; config?: Record<string, unknown>; envFile?: string; platformOwnsEnv?: boolean; webDir?: string } = {}) {
  const db = createDb("sqlite::memory:");
  await migrateToLatest(db);
  const config = configSchema.parse({ QS_PUBLIC_URL: "http://localhost:8080", DATABASE_URL: "sqlite::memory:", SIGNUP_MODE: signup, NOTIFICATION_LANGUAGE: "de", ...generateInstanceSecrets(), ...extra.config });
  const app = await createApp({ runtime: { mode: "ready", config, db, envFile: extra.envFile ?? "none", webDir: extra.webDir ?? null, platformOwnsEnv: extra.platformOwnsEnv }, logger: createLogger("silent" as "info"), hasher: fakeHasher, ...extra.deps });
  await app.init();
  return { app, db, setupCode: firstAccountCode(config.SESSION_SECRET) };
}

/** The setup code of an app, however a test built it. */
export const setupCodeOf = (app: INestApplication) => firstAccountCode(app.get<{ secret: string }>(SIGNIN_SETTINGS, { strict: false }).secret);

/** Minimal cookie jar so requests behave like a browser. */
export function agent(app: INestApplication) {
  const a = request.agent(app.getHttpServer());
  let csrf = "";
  return {
    a,
    async register(email: string, password = "correct horse battery") {
      const r = await a.post("/api/v1/auth/register").send({ email, name: "Test", password, setupCode: setupCodeOf(app) });
      csrf = r.body.csrfToken ?? csrf;
      return r;
    },
    async login(email: string, password = "correct horse battery") {
      const r = await a.post("/api/v1/auth/login").send({ email, password });
      csrf = r.body.csrfToken ?? csrf;
      return r;
    },
    post: (url: string, body: object, withCsrf = true) => (withCsrf ? a.post(url).set("x-csrf-token", csrf) : a.post(url)).send(body),
    put: (url: string, body: object) => a.put(url).set("x-csrf-token", csrf).send(body),
    /** A request whose body is raw bytes, e.g. a zip file. */
    raw: (url: string, body: Buffer, contentType: string) => a.post(url).set("x-csrf-token", csrf).set("content-type", contentType).send(body),
    patch: (url: string, body: object) => a.patch(url).set("x-csrf-token", csrf).send(body),
    del: (url: string) => a.delete(url).set("x-csrf-token", csrf),
    get: (url: string) => a.get(url),
  };
}

