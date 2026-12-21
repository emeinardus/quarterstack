import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { configSchema, generateInstanceSecrets } from "@quarterdeck/config";
import { createDb, migrateToLatest, type Db } from "@quarterdeck/db";
import type { PasswordHasher } from "@quarterdeck/core";
import { createApp } from "../src/create-app";
import { createLogger } from "../src/logger";

// Plain hasher keeps the tests fast; production uses Argon2id.
const fakeHasher: PasswordHasher = { hash: async (p) => `plain:${p}`, verify: async (h, p) => h === `plain:${p}` };

async function readyApp(signup: "first-user" | "open" | "closed" = "first-user") {
  const db = createDb("sqlite::memory:");
  await migrateToLatest(db);
  const config = configSchema.parse({ QD_PUBLIC_URL: "http://localhost:8080", DATABASE_URL: "sqlite::memory:", SIGNUP_MODE: signup, ...generateInstanceSecrets() });
  const app = await createApp({ runtime: { mode: "ready", config, db, envFile: "none", webDir: null }, logger: createLogger("silent" as "info"), hasher: fakeHasher });
  await app.init();
  return { app, db };
}

/** Minimal cookie jar so requests behave like a browser. */
function agent(app: INestApplication) {
  const a = request.agent(app.getHttpServer());
  let csrf = "";
  return {
    a,
    async register(email: string, password = "correct horse battery") {
      const r = await a.post("/api/v1/auth/register").send({ email, name: "Test", password });
      csrf = r.body.csrfToken ?? csrf;
      return r;
    },
    async login(email: string, password = "correct horse battery") {
      const r = await a.post("/api/v1/auth/login").send({ email, password });
      csrf = r.body.csrfToken ?? csrf;
      return r;
    },
    post: (url: string, body: object, withCsrf = true) => (withCsrf ? a.post(url).set("x-csrf-token", csrf) : a.post(url)).send(body),
    patch: (url: string, body: object) => a.patch(url).set("x-csrf-token", csrf).send(body),
    del: (url: string) => a.delete(url).set("x-csrf-token", csrf),
    get: (url: string) => a.get(url),
  };
}

describe("auth", () => {
  let app: INestApplication;
  let db: Db;
  beforeAll(async () => ({ app, db } = await readyApp()));
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("lets only the first user sign up in first-user mode, as admin", async () => {
    const s0 = await request(app.getHttpServer()).get("/api/v1/auth/status").expect(200);
    expect(s0.body).toMatchObject({ signedIn: false, signupOpen: true });

    const first = agent(app);
    const r = await first.register("Owner@Example.org");
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ email: "owner@example.org", role: "admin" });
    expect(r.headers["set-cookie"]?.join(";")).toMatch(/qd_session=.*HttpOnly/);
    expect(JSON.stringify(r.body)).not.toContain("passwordHash");

    expect((await agent(app).register("second@example.org")).status).toBe(403);
    const s1 = await request(app.getHttpServer()).get("/api/v1/auth/status").expect(200);
    expect(s1.body.signupOpen).toBe(false);
  });

  it("rejects wrong passwords with the same message as unknown e-mails", async () => {
    const a = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email: "owner@example.org", password: "wrong password!!" }).expect(403);
    const b = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email: "nobody@example.org", password: "wrong password!!" }).expect(403);
    expect(a.body.detail).toBe(b.body.detail);
  });

  it("requires a session and a CSRF token for changes", async () => {
    await request(app.getHttpServer()).get("/api/v1/me").expect(401);
    const u = agent(app);
    expect((await u.login("owner@example.org")).status).toBe(200);
    await u.get("/api/v1/me").expect(200);
    await u.post("/api/v1/projects", { name: "No CSRF" }, false).expect(403);
    await u.post("/api/v1/projects", { name: "With CSRF" }).expect(201);
  });

  it("logs out and lists or revokes sessions", async () => {
    const u = agent(app);
    await u.login("owner@example.org");
    const list = await u.get("/api/v1/me/sessions").expect(200);
    expect(list.body.some((s: { current: boolean }) => s.current)).toBe(true);
    await u.post("/api/v1/auth/logout", {}).expect(204);
    await u.get("/api/v1/me").expect(401);
  });
});

describe("projects and areas", () => {
  let app: INestApplication;
  let db: Db;
  beforeAll(async () => ({ app, db } = await readyApp("open")));
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("creates, filters, updates and deletes projects per user", async () => {
    const alice = agent(app);
    const bob = agent(app);
    await alice.register("alice@example.org");
    await bob.register("bob@example.org");

    const area = await alice.post("/api/v1/areas", { name: "Kunde A" }).expect(201);
    const p = await alice.post("/api/v1/projects", { name: "Website", areaId: area.body.id, startDate: "2026-12-01" }).expect(201);
    await alice.post("/api/v1/projects", { name: "Other" }).expect(201);

    const inArea = await alice.get(`/api/v1/projects?area=${area.body.id}`).expect(200);
    expect(inArea.body.items.map((x: { name: string }) => x.name)).toEqual(["Website"]);

    await bob.get(`/api/v1/projects/${p.body.id}`).expect(404);
    expect((await bob.get("/api/v1/projects").expect(200)).body.items).toEqual([]);

    const bad = await alice.post("/api/v1/projects", { name: "", startDate: "01.12.2026" }).expect(422);
    expect(bad.headers["content-type"]).toContain("application/problem+json");

    const upd = await alice.patch(`/api/v1/projects/${p.body.id}`, { status: "paused" }).expect(200);
    expect(upd.body.status).toBe("paused");
    await alice.del(`/api/v1/projects/${p.body.id}`).expect(204);
    await alice.get(`/api/v1/projects/${p.body.id}`).expect(404);
  });
});
