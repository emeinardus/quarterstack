import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { ExternalIdentity, MailMessage } from "@quarterstack/core";
import { generateInstanceSecrets } from "@quarterstack/config";
import { firstAccountCode } from "@quarterstack/core";
import type { LoginProvider } from "../src/auth/login-providers";
import { agent, readyApp } from "./helpers";

const PASSWORD = "correct horse battery";
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);

function envFile() {
  const file = join(mkdtempSync(join(tmpdir(), "qs-sec-")), "quarterstack.env");
  const s = generateInstanceSecrets();
  writeFileSync(file, `QS_PUBLIC_URL=http://localhost:8080\nDATABASE_URL=sqlite::memory:\nSESSION_SECRET=${s.SESSION_SECRET}\nENCRYPTION_KEY=${s.ENCRYPTION_KEY}\n`, { mode: 0o600 });
  return file;
}

class FakeProvider implements LoginProvider {
  readonly id = "oidc";
  readonly label = "SSO";
  constructor(public identity: ExternalIdentity) {}
  async authorizationUrl({ state, redirectUri }: { state: string; redirectUri: string }) {
    return `${redirectUri}?code=abc&state=${state}`;
  }
  async callback() {
    return this.identity;
  }
}
const identity = (email: string, subject = "sub-1"): ExternalIdentity => ({ provider: "oidc", subject, email, emailVerified: true, name: "Someone" });

async function externalSignIn(a: ReturnType<typeof request.agent>, query = "") {
  const start = await a.get(`/api/v1/auth/oidc/start${query}`).expect(302);
  const cb = new URL(start.headers.location!);
  return (await a.get(cb.pathname + cb.search).expect(302)).headers.location as string;
}

describe("access tokens and the spelling of paths", () => {
  it("cannot reach session-only routes however the path is written", async () => {
    const { app } = await readyApp("open", { envFile: envFile() });
    const me = agent(app);
    await me.register("admin@example.org");
    const { token } = (await me.post("/api/v1/tokens", { name: "cli", scope: "full" })).body;
    const call = (method: "get" | "put" | "post" | "patch" | "delete", path: string, body?: object) => request(app.getHttpServer())[method](path).set("authorization", `Bearer ${token}`).send(body);
    for (const [method, path, body] of [
      ["get", "/api/v1/settings"], ["get", "/api/v1/Settings"], ["get", "/API/v1/settings"], ["get", "/api/v1/settings/"], ["put", "/api/v1/Settings", { set: { MAIL_DRIVER: "log" } }],
      ["post", "/api/v1/Settings/restart", {}], ["post", "/api/v1/Tokens", { name: "x", scope: "full" }], ["get", "/api/v1/tokens"], ["get", "/api/v1/me/Sessions"], ["get", "/api/v1/me/sessions"],
      ["patch", "/api/v1/Me", { name: "x" }], ["patch", "/api/v1/me", { name: "x" }], ["post", "/api/v1/me/password", {}], ["post", "/api/v1/me/confirm", {}], ["delete", "/api/v1/me", {}],
    ] as const) {
      expect([403, 404], `${method} ${path}`).toContain((await call(method, path, body)).status);
    }
    expect((await call("get", "/api/v1/notes")).status).toBe(200);
    expect((await call("get", "/api/v1/me")).status).toBe(200);
    await app.close();
  });

  it("keeps a skills token inside the skills API", async () => {
    const { app } = await readyApp("open");
    const me = agent(app);
    await me.register("admin@example.org");
    const { token } = (await me.post("/api/v1/tokens", { name: "cli", scope: "skills" })).body;
    const get = async (path: string) => (await request(app.getHttpServer()).get(path).set("authorization", `Bearer ${token}`)).status;
    expect(await get("/api/v1/skills")).toBe(200);
    for (const p of ["/api/v1/notes", "/api/v1/dashboard", "/api/v1/me", "/api/v1/settings", "/api/v1/Notes"]) expect([403, 404], p).toContain(await get(p));
    await app.close();
  });
});

describe("the first account", () => {
  it("needs the setup code, so whoever opens the page first cannot take the instance", async () => {
    const { app, setupCode } = await readyApp("first-user");
    const send = (body: object) => request(app.getHttpServer()).post("/api/v1/auth/register").send({ email: "a@example.org", name: "A", password: PASSWORD, ...body });
    expect((await request(app.getHttpServer()).get("/api/v1/auth/status")).body.firstAccount).toBe(true);
    expect((await send({})).status).toBe(403);
    expect((await send({ setupCode: "AAAA-BBBB-CCCC" })).status).toBe(403);
    const ok = await send({ setupCode: setupCode.toLowerCase() });
    expect(ok.status).toBe(201);
    expect(ok.body.user.role).toBe("admin");
    expect((await request(app.getHttpServer()).get("/api/v1/auth/status")).body.firstAccount).toBe(false);
    await app.close();
  });

  it("is limited in how often codes can be guessed", async () => {
    const { app, setupCode } = await readyApp("first-user", { config: { LOGIN_MAX_FAILURES: 3 } });
    const send = (setupCode: string) => request(app.getHttpServer()).post("/api/v1/auth/register").send({ email: "a@example.org", name: "A", password: PASSWORD, setupCode });
    for (let i = 0; i < 3; i++) expect((await send("AAAA-BBBB-CCCC")).status).toBe(403);
    expect((await send(setupCode)).status).toBe(429);
    await app.close();
  });

  it("exists once, also when several people sign up at the same moment", async () => {
    for (const mode of ["first-user", "open"] as const) {
      const slow = { hash: async (p: string) => (await new Promise((r) => setTimeout(r, 20)), `plain:${p}`), verify: async (h: string, p: string) => h === `plain:${p}` };
      const { app, setupCode, db } = await readyApp(mode, { deps: { hasher: slow } });
      await Promise.all([1, 2, 3].map((i) => request(app.getHttpServer()).post("/api/v1/auth/register").send({ email: `r${i}@example.org`, name: "R", password: PASSWORD, setupCode })));
      const users = await db.kysely.selectFrom("users").select("role").execute();
      expect(users.filter((u) => u.role === "admin"), mode).toHaveLength(1);
      if (mode === "first-user") expect(users).toHaveLength(1);
      await app.close();
    }
  });

  it("through an external provider needs the code as well", async () => {
    const { app, setupCode } = await readyApp("first-user", { deps: { loginProviders: [new FakeProvider(identity("ana@example.org"))] } });
    expect(await externalSignIn(request.agent(app.getHttpServer()))).toContain("login_error");
    const a = request.agent(app.getHttpServer());
    expect(await externalSignIn(a, `?code=${encodeURIComponent(setupCode)}`)).toContain("login=ok");
    expect((await a.get("/api/v1/me")).body.role).toBe("admin");
    await app.close();
  });

  it("the code depends on the session secret only", () => {
    expect(firstAccountCode("a".repeat(40))).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(firstAccountCode("a".repeat(40))).toBe(firstAccountCode("a".repeat(40)));
    expect(firstAccountCode("a".repeat(40))).not.toBe(firstAccountCode("b".repeat(40)));
  });
});

describe("linking an external identity", () => {
  it("does not join an account whose address nobody confirmed", async () => {
    const sent: MailMessage[] = [];
    const { app, db } = await readyApp("open", { deps: { loginProviders: [new FakeProvider(identity("victim@example.org"))], mailer: { send: async (m) => void sent.push(m) as never } }, config: { MAIL_DRIVER: "smtp", SMTP_URL: "smtp://localhost:25" } });
    await agent(app).register("admin@example.org");
    const attacker = agent(app);
    await attacker.register("victim@example.org");
    await attacker.post("/api/v1/tokens", { name: "keep", scope: "full" }).expect(201);
    const victim = request.agent(app.getHttpServer());
    expect(await externalSignIn(victim)).toContain("login_error");
    expect((await victim.get("/api/v1/me")).status).toBe(401);

    // The owner of the mailbox takes the account over with a reset link; nothing of the earlier access is left.
    await victim.post("/api/v1/auth/password-reset").send({ email: "victim@example.org" }).expect(202);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await victim.post("/api/v1/auth/password-reset/confirm").send({ token: /token=([\w-]+)/.exec(sent[0]!.text)![1], password: "another long password" }).expect(204);
    expect((await attacker.get("/api/v1/me")).status).toBe(401);
    expect(await db.kysely.selectFrom("api_tokens").selectAll().execute()).toHaveLength(0);
    expect(await externalSignIn(victim)).toContain("login=ok");
    expect((await victim.get("/api/v1/me")).body.email).toBe("victim@example.org");
    await app.close();
  });

  it("a changed address is unconfirmed again, and identities of the earlier owner go with the reset", async () => {
    const provider = new FakeProvider(identity("mallory@example.org", "mallory"));
    const { app, db } = await readyApp("open", { deps: { loginProviders: [provider] } });
    const mallory = agent(app);
    await mallory.register("mallory@example.org"); // the first account is confirmed by the setup code
    expect(await externalSignIn(request.agent(app.getHttpServer()))).toContain("login=ok");
    await mallory.patch("/api/v1/me", { email: "victim@example.org", currentPassword: PASSWORD }).expect(200);
    provider.identity = identity("victim@example.org", "victim");
    expect(await externalSignIn(request.agent(app.getHttpServer()))).toContain("login_error");
    const { AccountService, systemClock } = await import("@quarterstack/core");
    const { SqlUserRepository, SqlSessionRepository, SqlPasswordResetRepository, SqlApiTokenRepository, SqlIdentityRepository, SqlPushSubscriptionRepository } = await import("@quarterstack/db");
    const accounts = new AccountService(new SqlUserRepository(db), new SqlSessionRepository(db), new SqlPasswordResetRepository(db), { hash: async (p) => `plain:${p}`, verify: async () => false }, systemClock, { localEnabled: true }, { tokens: new SqlApiTokenRepository(db), identities: new SqlIdentityRepository(db), push: new SqlPushSubscriptionRepository(db) });
    const reset = await accounts.createReset("victim@example.org");
    await accounts.reset(reset!.token, "another long password");
    provider.identity = identity("mallory@example.org", "mallory");
    const m = request.agent(app.getHttpServer());
    await externalSignIn(m);
    expect((await m.get("/api/v1/me")).body.email).not.toBe("victim@example.org");
    await app.close();
  });
});

describe("recent confirmation", () => {
  it("is needed for settings and tokens, and lasts ten minutes", async () => {
    const { app, db } = await readyApp("open", { envFile: envFile(), deps: { supervised: true, onRestart: () => undefined } });
    const me = agent(app);
    await me.register("admin@example.org");
    const age = (minutes: number) => db.kysely.updateTable("sessions").set({ confirmed_at: db.ts(ago(minutes)) }).execute();
    const change = () => me.put("/api/v1/settings", { set: { NOTIFICATION_LANGUAGE: "en" } });
    await age(9);
    expect((await change()).status).toBe(200);
    await age(11);
    for (const r of [await change(), await me.post("/api/v1/settings/restart", {}), await me.post("/api/v1/settings/test", { target: "oidc" }), await me.post("/api/v1/tokens", { name: "x", scope: "full" })]) {
      expect(r.status).toBe(403);
      expect(r.body.title).toBe("Confirmation required");
    }
    expect((await me.get("/api/v1/settings")).status).toBe(200);
    expect((await me.post("/api/v1/me/confirm", { password: "wrong" })).status).toBe(422);
    expect((await me.post("/api/v1/me/confirm", { password: PASSWORD })).status).toBe(204);
    expect((await change()).status).toBe(200);
    await app.close();
  });

  it("does not let the browser choose programs the server runs", async () => {
    const { app } = await readyApp("open", { envFile: envFile() });
    const me = agent(app);
    await me.register("admin@example.org");
    for (const key of ["QS_PLUGINS", "REVIEW_CLAUDE_BIN"]) expect((await me.put("/api/v1/settings", { set: { [key]: "/tmp/x.js" } })).status, key).toBe(422);
    await app.close();
  });
});

describe("password guessing in a session", () => {
  it("is limited for the e-mail address, deletion and confirmation", async () => {
    const { app } = await readyApp("open", { config: { LOGIN_MAX_FAILURES: 3 } });
    const me = agent(app);
    await me.register("a@example.org");
    await me.patch("/api/v1/me", { email: "b@example.org", currentPassword: "x" }).expect(422);
    await me.del("/api/v1/me").send({ email: "a@example.org", password: "x" }).expect(422);
    await me.post("/api/v1/me/confirm", { password: "x" }).expect(422);
    await me.patch("/api/v1/me", { email: "b@example.org", currentPassword: PASSWORD }).expect(429);
    await me.del("/api/v1/me").send({ email: "a@example.org", password: PASSWORD }).expect(429);
    await me.post("/api/v1/me/confirm", { password: PASSWORD }).expect(429);
    await me.patch("/api/v1/me", { name: "Still possible" }).expect(200);
    await app.close();
  });

  it("changing the password revokes access tokens", async () => {
    const { app } = await readyApp("open");
    const me = agent(app);
    await me.register("a@example.org");
    const { token } = (await me.post("/api/v1/tokens", { name: "cli", scope: "full" })).body;
    await me.post("/api/v1/me/password", { currentPassword: PASSWORD, password: "another long password" }).expect(204);
    expect((await request(app.getHttpServer()).get("/api/v1/notes").set("authorization", `Bearer ${token}`)).status).toBe(401);
    await app.close();
  });
});

describe("requests from other sites", () => {
  it("cannot sign somebody in or out", async () => {
    const { app } = await readyApp("open");
    const me = agent(app);
    await me.register("a@example.org");
    const post = (path: string) => request(app.getHttpServer()).post(path);
    const form = await post("/api/v1/auth/login").type("form").send({ email: "a@example.org", password: PASSWORD });
    expect(form.status).toBe(422);
    expect(form.headers["set-cookie"]).toBeUndefined();
    for (const origin of ["https://evil.example", "null"]) {
      const r = await post("/api/v1/auth/login").set("origin", origin).send({ email: "a@example.org", password: PASSWORD });
      expect(r.status, origin).toBe(403);
      const out = await post("/api/v1/auth/logout").set("origin", origin);
      expect(out.status, origin).toBe(403);
      expect(out.headers["set-cookie"]).toBeUndefined();
    }
    expect((await post("/api/v1/auth/login").set("origin", "http://localhost:8080").send({ email: "a@example.org", password: PASSWORD })).status).toBe(200);
    await app.close();
    const split = await readyApp("open", { config: { CORS_ORIGINS: "https://app.example.org" } });
    expect((await request(split.app.getHttpServer()).post("/api/v1/auth/logout").set("origin", "https://app.example.org")).status).toBe(204);
    await split.app.close();
  });

  it("answers the browser's question before the sign-in check, and errors stay readable for the other address", async () => {
    const origin = "https://app.example.org";
    const { app } = await readyApp("open", { config: { CORS_ORIGINS: origin } });
    const http = () => request(app.getHttpServer());
    for (const path of ["/api/v1/skills/storage", "/api/v1/skills/import", "/api/v1/tasks"]) {
      const r = await http().options(path).set("origin", origin).set("access-control-request-method", "POST").set("access-control-request-headers", "content-type,x-csrf-token");
      expect(r.status, path).toBe(204);
      expect(r.headers["access-control-allow-origin"], path).toBe(origin);
      const refused = await http().post(path).set("origin", origin).send({});
      expect(refused.status, path).toBe(401);
      expect(refused.headers["access-control-allow-origin"], path).toBe(origin);
    }
    const stranger = await http().options("/api/v1/skills/storage").set("origin", "https://evil.example").set("access-control-request-method", "POST");
    expect(stranger.headers["access-control-allow-origin"]).toBeUndefined();
    await app.close();
  });

  it("a malformed cookie counts as no cookie", async () => {
    const { app } = await readyApp("open");
    expect((await request(app.getHttpServer()).get("/api/v1/auth/status").set("cookie", "qs_session=%")).status).toBe(200);
    await app.close();
  });
});

describe("client addresses behind a proxy", () => {
  async function guesses(trust: string, forwarded: (i: number) => string) {
    const { app } = await readyApp("open", { config: { TRUST_PROXY: trust, LOGIN_MAX_FAILURES: 1 } });
    const out: number[] = [];
    for (let i = 0; i < 8; i++) out.push((await request(app.getHttpServer()).post("/api/v1/auth/login").set("x-forwarded-for", forwarded(i)).send({ email: `u${i}@example.org`, password: "x" })).status);
    await app.close();
    return out;
  }
  it("cannot be invented by the client", async () => {
    expect(await guesses("true", (i) => `10.9.9.${i}, 203.0.113.7`)).toContain(429);
    expect(await guesses("2", (i) => `10.9.9.${i}, 203.0.113.7, 10.0.0.1`)).toContain(429);
    expect(await guesses("loopback, 10.0.0.0/8", (i) => `198.51.100.${i}, 203.0.113.7, 10.0.0.1`)).toContain(429);
    expect(await guesses("true", (i) => `203.0.113.${i}`)).not.toContain(429);
  });
});

describe("password reset", () => {
  it("answers before the mail is sent, so the time does not tell which addresses exist", async () => {
    let release = () => undefined as void;
    const gate = new Promise<void>((r) => (release = r));
    const { app } = await readyApp("open", { deps: { mailer: { send: async () => (await gate, { id: "1" }) } }, config: { MAIL_DRIVER: "smtp", SMTP_URL: "smtp://localhost:25" } });
    await agent(app).register("a@example.org");
    const r = await request(app.getHttpServer()).post("/api/v1/auth/password-reset").send({ email: "a@example.org" }).timeout(2000);
    expect(r.status).toBe(202);
    release();
    await app.close();
  });
});

describe("references to other people's things", () => {
  it("a project cannot use somebody else's area", async () => {
    const { app } = await readyApp("open");
    const ada = agent(app);
    const bob = agent(app);
    await ada.register("ada@example.org");
    await bob.register("bob@example.org");
    const area = (await ada.post("/api/v1/areas", { name: "Private" })).body;
    for (const areaId of [area.id, "missing"]) expect((await bob.post("/api/v1/projects", { name: "P", areaId })).status, areaId).toBe(422);
    const mine = (await bob.post("/api/v1/projects", { name: "P" }).expect(201)).body;
    expect((await bob.patch(`/api/v1/projects/${mine.id}`, { areaId: area.id })).status).toBe(422);
    expect((await ada.post("/api/v1/projects", { name: "P", areaId: area.id })).status).toBe(201);
    await app.close();
  });
});

describe("stored cloud credentials", () => {
  it("are not sent to a new address without entering them again", async () => {
    const seen: string[] = [];
    const server = createServer((req, res) => {
      seen.push(`${req.url} ${req.headers.authorization ?? ""}`);
      res.writeHead(200, { "content-type": "application/json" }).end('{"a":1}');
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const { app } = await readyApp("open", { config: { USAGE_ALLOW_PRIVATE_HOSTS: "true" } });
    const me = agent(app);
    await me.register("a@example.org");
    const made = await me.post("/api/v1/cloud/accounts", { provider: "http-json", name: "n", credentials: { url: `http://127.0.0.1:${port}/one`, headerName: "Authorization", headerValue: "Bearer SECRET", metrics: "a | A | x | a" } }).expect(201);
    const path = `/api/v1/cloud/accounts/${made.body.id}`;
    seen.length = 0;
    const moved = await me.patch(path, { credentials: { url: `http://localhost:${port}/two` } });
    expect(moved.status).toBe(422);
    expect(moved.body.detail).toMatch(/again/);
    expect(seen).toEqual([]);
    await me.patch(path, { credentials: { url: `http://127.0.0.1:${port}/two` } }).expect(200); // the same server
    await me.patch(path, { credentials: { url: `http://localhost:${port}/three`, headerValue: "Bearer NEW" } }).expect(200);
    expect(seen.filter((s) => s.startsWith("/three")).every((s) => s === "/three Bearer NEW")).toBe(true);
    await app.close();
    server.close();
  });
});
