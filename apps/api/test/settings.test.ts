import { chmodSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generateInstanceSecrets } from "@quarterstack/config";
import { agent, readyApp } from "./helpers";

/** A real instance file always holds the required keys. */
function envFile(text = "") {
  const dir = mkdtempSync(join(tmpdir(), "qs-settings-"));
  const file = join(dir, "quarterstack.env");
  const { SESSION_SECRET, ENCRYPTION_KEY } = generateInstanceSecrets();
  const base = `QS_PUBLIC_URL=http://localhost:8080\nDATABASE_URL=sqlite::memory:\nSESSION_SECRET=${SESSION_SECRET}\nENCRYPTION_KEY=${ENCRYPTION_KEY}\n`;
  writeFileSync(file, base + text);
  chmodSync(file, 0o600);
  return file;
}

const OLD_ENV = { ...process.env };
afterEach(() => {
  for (const k of Object.keys(process.env)) if (!(k in OLD_ENV)) delete process.env[k];
  Object.assign(process.env, OLD_ENV);
});

async function admin(opts: Parameters<typeof readyApp>[1] = {}) {
  const ctx = await readyApp("open", opts);
  const me = agent(ctx.app);
  await me.register("admin@example.org");
  return { ...ctx, me };
}

describe("settings", () => {
  it("is for admins only", async () => {
    const file = envFile("# my comment\nMAIL_DRIVER=log\n");
    const { app, me } = await admin({ envFile: file });
    expect((await me.get("/api/v1/settings")).status).toBe(200);
    const other = agent(app);
    await other.register("second@example.org");
    expect((await other.get("/api/v1/settings")).status).toBe(403);
    expect((await other.put("/api/v1/settings", { set: { MAIL_DRIVER: "log" } })).status).toBe(403);
  });

  it("shows values of plain keys, never the value of a secret, and marks locked and planned keys", async () => {
    const file = envFile("NOTIFICATION_LANGUAGE=en\nOIDC_CLIENT_SECRET=very-secret-value-123\n");
    const { me } = await admin({ envFile: file });
    const res = await me.get("/api/v1/settings");
    expect(JSON.stringify(res.body)).not.toContain("very-secret-value-123");
    expect(JSON.stringify(res.body)).not.toContain("sqlite::memory:");
    const by = (k: string) => res.body.items.find((i: { key: string }) => i.key === k);
    expect(by("NOTIFICATION_LANGUAGE")).toMatchObject({ value: "en", state: "editable", secret: false, isSet: true });
    expect(by("OIDC_CLIENT_SECRET")).toMatchObject({ value: null, secret: true, isSet: true, state: "editable" });
    expect(by("DATABASE_URL")).toMatchObject({ state: "locked", value: null });
    expect(by("SESSION_SECRET").state).toBe("locked");
    expect(res.body.writable).toBe(true);
    expect(res.body.canRestart).toBe(false);
  });

  it("writes a change, keeps comments and mode, records who changed which key (not the value) and asks for a restart", async () => {
    const file = envFile("# my comment\nMAIL_DRIVER=log\n");
    const { me, db } = await admin({ envFile: file });
    const res = await me.put("/api/v1/settings", { set: { NOTIFICATION_LANGUAGE: "en", OIDC_CLIENT_SECRET: "s3cret-value-that-must-not-leak" } });
    expect(res.status).toBe(200);
    expect(res.body.changed).toEqual(["NOTIFICATION_LANGUAGE", "OIDC_CLIENT_SECRET"]);
    expect(JSON.stringify(res.body)).not.toContain("s3cret-value-that-must-not-leak");
    const text = readFileSync(file, "utf8");
    expect(text).toContain("# my comment");
    expect(text).toContain("MAIL_DRIVER=log");
    expect(text).toContain("NOTIFICATION_LANGUAGE=en");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(res.body.overview.restartPending).toBe(true);
    expect(res.body.overview.items.find((i: { key: string }) => i.key === "NOTIFICATION_LANGUAGE").pendingRestart).toBe(true);
    const audit = await db.kysely.selectFrom("config_audit").selectAll().orderBy("key").execute();
    expect(audit.map((a) => [a.key, a.action])).toEqual([["NOTIFICATION_LANGUAGE", "set"], ["OIDC_CLIENT_SECRET", "set"]]);
    expect(JSON.stringify(audit)).not.toContain("s3cret-value-that-must-not-leak");
    const again = await me.get("/api/v1/settings");
    expect(again.body.history.map((h: { key: string }) => h.key).sort()).toEqual(["NOTIFICATION_LANGUAGE", "OIDC_CLIENT_SECRET"]);
    expect(again.body.history[0].by).toBe("admin@example.org");
  });

  it("clears a key", async () => {
    const file = envFile("NOTIFICATION_LANGUAGE=en\n");
    const { me } = await admin({ envFile: file });
    const res = await me.put("/api/v1/settings", { clear: ["NOTIFICATION_LANGUAGE"] });
    expect(res.status).toBe(200);
    expect(readFileSync(file, "utf8")).not.toMatch(/NOTIFICATION_LANGUAGE=en/);
  });

  it("writes nothing when the result would not load", async () => {
    const file = envFile("MAIL_DRIVER=log\n");
    const before = readFileSync(file, "utf8");
    const { me, db } = await admin({ envFile: file });
    const res = await me.put("/api/v1/settings", { set: { SIGNUP_MODE: "banana" } });
    expect(res.status).toBe(422);
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(await db.kysely.selectFrom("config_audit").selectAll().execute()).toHaveLength(0);
  });

  it("refuses locked, unknown, planned and platform-owned keys, and bad values", async () => {
    const file = envFile("");
    const before = readFileSync(file, "utf8");
    process.env.CRON_SECRET = "owned-by-the-platform-0123456789";
    const { me } = await admin({ envFile: file });
    expect((await me.put("/api/v1/settings", { set: { DATABASE_URL: "postgres://x/y" } })).status).toBe(422);
    expect((await me.put("/api/v1/settings", { set: { ENCRYPTION_KEY: "x" } })).status).toBe(422);
    expect((await me.put("/api/v1/settings", { set: { NOT_A_KEY: "x" } })).status).toBe(422);
    expect((await me.put("/api/v1/settings", { set: { CRON_SECRET: "another-secret-0123456789abcdef" } })).status).toBe(409);
    expect((await me.put("/api/v1/settings", { set: { MAIL_DRIVER: "log\nSESSION_SECRET=evil" } })).status).toBe(422);
    expect((await me.put("/api/v1/settings", { set: { MAIL_DRIVER: "  " } })).status).toBe(422);
    expect((await me.put("/api/v1/settings", {})).status).toBe(422);
    const view = await me.get("/api/v1/settings");
    expect(view.body.items.find((i: { key: string }) => i.key === "CRON_SECRET")).toMatchObject({ state: "platform", value: null });
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("only shows on platforms that own the environment", async () => {
    const { me } = await admin({ envFile: envFile(""), platformOwnsEnv: true });
    const res = await me.get("/api/v1/settings");
    expect(res.body).toMatchObject({ writable: false, reason: "platform", canRestart: false });
    expect((await me.put("/api/v1/settings", { set: { MAIL_DRIVER: "log" } })).status).toBe(409);
    expect((await me.post("/api/v1/settings/restart", {})).status).toBe(409);
  });

  it("restarts only when something starts the server again", async () => {
    let restarted = 0;
    const off = await admin({ envFile: envFile(""), deps: { onRestart: () => void restarted++ } });
    expect((await off.me.post("/api/v1/settings/restart", {})).status).toBe(409);
    const on = await admin({ envFile: envFile(""), deps: { onRestart: () => void restarted++, supervised: true } });
    expect((await on.me.get("/api/v1/settings")).body.canRestart).toBe(true);
    expect((await on.me.post("/api/v1/settings/restart", {})).status).toBe(202);
    await new Promise((r) => setTimeout(r, 450));
    expect(restarted).toBe(1);
  });

  it("is closed to access tokens", async () => {
    const { app, me } = await admin({ envFile: envFile("") });
    const { token } = (await me.post("/api/v1/tokens", { name: "cli", scope: "full" })).body;
    const res = await agent(app).a.get("/api/v1/settings").set("authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
  });
});

describe("connection tests", () => {
  it("tells accepted from refused GitHub credentials, for admins only", async () => {
    let error = "bad_verification_code";
    const connectionFetch = (async () => new Response(JSON.stringify({ error }), { status: 200 })) as unknown as typeof fetch;
    const app = (await readyApp("open", { deps: { connectionFetch }, config: { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" } })).app;
    const admin = agent(app);
    await admin.register("admin@example.org");
    const member = agent(app);
    await member.register("member@example.org");
    expect((await admin.post("/api/v1/settings/test", { target: "github" }).expect(200)).body).toEqual({ ok: true, reason: "ok" });
    error = "incorrect_client_credentials";
    expect((await admin.post("/api/v1/settings/test", { target: "github" }).expect(200)).body).toEqual({ ok: false, reason: "refused" });
    expect((await admin.post("/api/v1/settings/test", { target: "oidc" }).expect(200)).body).toEqual({ ok: false, reason: "not_set" });
    await member.post("/api/v1/settings/test", { target: "github" }).expect(403);
    await app.close();
  });
});
