import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { firstAccountCode } from "@quarterstack/core";
import { generateInstanceSecrets, loadConfig } from "@quarterstack/config";
import { createApp } from "../src/create-app";
import { createLogger } from "../src/logger";
import { SetupService } from "../src/setup/setup.service";

function setupApp() {
  const dir = mkdtempSync(join(tmpdir(), "qs-"));
  const envFile = join(dir, "quarterstack.env");
  const setup = new SetupService(envFile);
  let restarted = false;
  const appPromise = createApp({
    runtime: { mode: "setup", envFile, webDir: null },
    logger: createLogger("silent" as "info"),
    setup,
    onSetupComplete: () => (restarted = true),
  });
  return { dir, envFile, setup, appPromise, wasRestarted: () => restarted };
}

describe("setup mode", () => {
  it("reports setup mode in meta and config.json", async () => {
    const { appPromise } = setupApp();
    const app = await appPromise;
    await app.init();
    const meta = await request(app.getHttpServer()).get("/api/v1/meta").expect(200);
    expect(meta.body.setupMode).toBe(true);
    const cfg = await request(app.getHttpServer()).get("/config.json").expect(200);
    expect(cfg.body.apiUrl).toBe("/api");
    await app.close();
  });

  it("rejects calls without the setup token and wrong codes", async () => {
    const { appPromise } = setupApp();
    const app = await appPromise;
    await app.init();
    const s = app.getHttpServer();
    await request(s).post("/api/v1/setup/test/db").send({ databaseUrl: "sqlite::memory:" }).expect(401);
    const bad = await request(s).post("/api/v1/setup/unlock").send({ code: "NOPE" }).expect(401);
    expect(bad.headers["content-type"]).toContain("application/problem+json");
    await app.close();
  });

  it("locks after five wrong codes", () => {
    let now = 0;
    const setup = new SetupService("/dev/null", () => now);
    for (let i = 0; i < 5; i++) expect(() => setup.unlock("x")).toThrow("wrong setup code");
    expect(() => setup.unlock(setup.code)).toThrow(/locked/);
    now += 16 * 60_000;
    expect(setup.unlock(setup.code.toLowerCase())).toBeTypeOf("string");
  });

  it("writes a valid quarterstack.env and closes setup afterwards", async () => {
    const { envFile, setup, appPromise, wasRestarted, dir } = setupApp();
    const app = await appPromise;
    await app.init();
    const s = app.getHttpServer();
    const { body } = await request(s).post("/api/v1/setup/unlock").send({ code: setup.code }).expect(200);
    const db = await request(s).post("/api/v1/setup/test/db").set("x-setup-token", body.token).send({ databaseUrl: `sqlite://${dir}/q.db` }).expect(200);
    expect(db.body).toEqual({ ok: true, dialect: "sqlite" });

    const done = await request(s)
      .post("/api/v1/setup/complete")
      .set("x-setup-token", body.token)
      .send({ publicUrl: "https://qs.example.org", databaseUrl: `sqlite://${dir}/q.db`, github: { mode: "oauth", clientId: "id", clientSecret: "secret" } })
      .expect(200);
    expect(done.body.written).toContain("ENCRYPTION_KEY");
    expect(JSON.stringify(done.body)).not.toContain("secret");
    const { config } = loadConfig({ env: {}, envFile }) as { config: { SESSION_SECRET: string } };
    expect(done.body.firstAccountCode).toBe(firstAccountCode(config.SESSION_SECRET));
    expect(statSync(envFile).mode & 0o777).toBe(0o600);
    expect(readFileSync(envFile, "utf8")).toContain("GITHUB_CLIENT_ID=id");

    const loaded = loadConfig({ env: {}, envFile });
    expect(loaded.status).toBe("ok");
    await request(s).post("/api/v1/setup/unlock").send({ code: setup.code }).expect(404);
    await new Promise((r) => setTimeout(r, 350));
    expect(wasRestarted()).toBe(true);
    await app.close();
  });

  it("push: generates working VAPID keys and never returns them", async () => {
    const { envFile, setup, appPromise, dir } = setupApp();
    const app = await appPromise;
    await app.init();
    const s = app.getHttpServer();
    const { body } = await request(s).post("/api/v1/setup/unlock").send({ code: setup.code }).expect(200);
    const done = await request(s).post("/api/v1/setup/complete").set("x-setup-token", body.token).send({ publicUrl: "https://qs.example.org", databaseUrl: `sqlite://${dir}/q.db`, push: true }).expect(200);
    expect(done.body.written).toEqual(expect.arrayContaining(["WEB_PUSH", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"]));
    const file = readFileSync(envFile, "utf8");
    const priv = /^VAPID_PRIVATE_KEY=(.+)$/m.exec(file)![1]!;
    expect(JSON.stringify(done.body)).not.toContain(priv);
    expect(loadConfig({ env: {}, envFile }).status).toBe("ok");
    await app.close();
  });

  it("without push nothing about push is written", async () => {
    const { envFile, setup, appPromise, dir } = setupApp();
    const app = await appPromise;
    await app.init();
    const s = app.getHttpServer();
    const { body } = await request(s).post("/api/v1/setup/unlock").send({ code: setup.code }).expect(200);
    await request(s).post("/api/v1/setup/complete").set("x-setup-token", body.token).send({ publicUrl: "https://qs.example.org", databaseUrl: `sqlite://${dir}/q.db` }).expect(200);
    expect(readFileSync(envFile, "utf8")).not.toMatch(/WEB_PUSH|VAPID/);
    await app.close();
  });

  it("suggests a SQLite file next to the configuration and saves only with a database that works", async () => {
    const { envFile, setup, appPromise, dir, wasRestarted } = setupApp();
    const app = await appPromise;
    await app.init();
    const s = app.getHttpServer();
    const { body } = await request(s).post("/api/v1/setup/unlock").send({ code: setup.code }).expect(200);
    expect(body).toMatchObject({ sqliteUrl: `sqlite://${dir}/quarterstack.db`, restarts: false });
    const send = (databaseUrl: string) => request(s).post("/api/v1/setup/complete").set("x-setup-token", body.token).send({ publicUrl: "https://qs.example.org", databaseUrl });
    const bad = await send("sqlite:///dev/null/q.db").expect(422);
    expect(bad.body.detail).toMatch(/^DATABASE_URL: /);
    expect(existsSync(envFile)).toBe(false);
    expect((await send(body.sqliteUrl).expect(200)).body.restarting).toBe(false);
    await new Promise((r) => setTimeout(r, 350));
    expect(wasRestarted()).toBe(true);
    await app.close();
  });

  it("keeps the keys an instance has already and checks leftovers in the file", async () => {
    const { envFile, setup, appPromise, dir } = setupApp();
    const old = generateInstanceSecrets();
    writeFileSync(envFile, `SESSION_SECRET=${old.SESSION_SECRET}\nENCRYPTION_KEY=${old.ENCRYPTION_KEY}\nMAIL_DRIVER=smtp\n`);
    const app = await appPromise;
    await app.init();
    const s = app.getHttpServer();
    const { body } = await request(s).post("/api/v1/setup/unlock").send({ code: setup.code }).expect(200);
    const send = (extra: object) => request(s).post("/api/v1/setup/complete").set("x-setup-token", body.token).send({ publicUrl: "https://qs.example.org", databaseUrl: `sqlite://${dir}/q.db`, ...extra });
    expect((await send({}).expect(422)).body.detail).toContain("SMTP_URL");
    await send({ mail: { driver: "log" } }).expect(200);
    const now = loadConfig({ env: {}, envFile });
    expect(now.status === "ok" && now.config).toMatchObject({ SESSION_SECRET: old.SESSION_SECRET, ENCRYPTION_KEY: old.ENCRYPTION_KEY });
    expect(readFileSync(`${envFile}.bak`, "utf8")).toContain("MAIL_DRIVER=smtp");
    await app.close();
  });

  it("rejects an incomplete configuration with 422", async () => {
    const { setup, appPromise } = setupApp();
    const app = await appPromise;
    await app.init();
    const s = app.getHttpServer();
    const { body } = await request(s).post("/api/v1/setup/unlock").send({ code: setup.code });
    await request(s).post("/api/v1/setup/complete").set("x-setup-token", body.token).send({ publicUrl: "nope", databaseUrl: "mysql://x", github: { mode: "oauth", clientId: "a", clientSecret: "b" } }).expect(422);
    await app.close();
  });
});
