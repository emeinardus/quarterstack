import { afterEach, describe, expect, it } from "vitest";
import type { MailMessage } from "@quarterstack/core";
import type { INestApplication } from "@nestjs/common";
import { agent, readyApp } from "./helpers";

let app: INestApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const PASSWORD = "correct horse battery";
const NEW = "another long password";

async function setup(mail: "smtp" | "log" = "smtp", signup: "open" | "first-user" = "open") {
  const sent: MailMessage[] = [];
  const r = await readyApp(signup, {
    deps: { mailer: { send: async (m: MailMessage) => void sent.push(m) } },
    config: mail === "smtp" ? { MAIL_DRIVER: "smtp", SMTP_URL: "smtp://localhost:25", MAIL_FROM: "qs@example.org" } : {},
  });
  app = r.app;
  const me = agent(r.app);
  await me.register("ada@example.org");
  return { app: r.app, db: r.db, me, sent };
}

const tokenIn = (m: MailMessage) => /reset\?token=([\w-]+)/.exec(m.text)![1]!;

describe("profile", () => {
  it("reads and changes name, time zone and language", async () => {
    const { me } = await setup();
    expect((await me.get("/api/v1/me")).body).toMatchObject({ email: "ada@example.org", language: null, hasPassword: true });
    const r = await me.patch("/api/v1/me", { name: "  Ada L  ", timezone: "Asia/Tokyo", language: "de" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: "Ada L", timezone: "Asia/Tokyo", language: "de" });
    expect((await me.get("/api/v1/auth/status")).body.language).toBe("de");
    expect((await me.patch("/api/v1/me", { timezone: "Mars/Olympus" })).status).toBe(422);
    expect((await me.patch("/api/v1/me", { name: " " })).status).toBe(422);
  });

  it("asks for the password before the e-mail address changes", async () => {
    const { app, me } = await setup();
    await agent(app).register("bob@example.org");
    expect((await me.patch("/api/v1/me", { email: "new@example.org" })).status).toBe(422);
    expect((await me.patch("/api/v1/me", { email: "bob@example.org", currentPassword: PASSWORD })).status).toBe(409);
    expect((await me.patch("/api/v1/me", { email: "New@Example.org", currentPassword: PASSWORD })).body.email).toBe("new@example.org");
    expect((await agent(app).login("new@example.org")).status).toBe(200);
  });

  it("needs a CSRF token to change anything", async () => {
    const { me } = await setup();
    expect((await me.a.patch("/api/v1/me").send({ name: "x" })).status).toBe(403);
  });
});

describe("changing the password", () => {
  it("keeps this session and ends the others", async () => {
    const { app, me } = await setup();
    const other = agent(app);
    await other.login("ada@example.org");
    expect((await me.post("/api/v1/me/password", { currentPassword: "wrong", password: NEW })).status).toBe(422);
    expect((await me.post("/api/v1/me/password", { currentPassword: PASSWORD, password: "short" })).status).toBe(422);
    expect((await me.post("/api/v1/me/password", { currentPassword: PASSWORD, password: NEW })).status).toBe(204);
    expect((await me.get("/api/v1/me")).status).toBe(200);
    expect((await other.get("/api/v1/me")).status).toBe(401);
    expect((await agent(app).login("ada@example.org", NEW)).status).toBe(200);
  });
});

describe("forgotten password", () => {
  it("mails a link that works once and signs out everywhere", async () => {
    const { app, me, sent } = await setup();
    const visitor = agent(app);
    expect((await visitor.a.post("/api/v1/auth/password-reset").send({ email: "ADA@example.org" })).status).toBe(202);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("ada@example.org");
    const token = tokenIn(sent[0]!);
    const confirm = (password: string) => visitor.a.post("/api/v1/auth/password-reset/confirm").send({ token, password });
    expect((await confirm("short")).status).toBe(422);
    expect((await confirm(NEW)).status).toBe(204);
    expect((await confirm(NEW)).status).toBe(422);
    expect((await me.get("/api/v1/me")).status).toBe(401);
    expect((await agent(app).login("ada@example.org", NEW)).status).toBe(200);
  });

  it("answers the same for an unknown address and sends nothing", async () => {
    const { app, sent } = await setup();
    const r = await agent(app).a.post("/api/v1/auth/password-reset").send({ email: "nobody@example.org" });
    expect(r.status).toBe(202);
    expect(r.body).toEqual({});
    expect(sent).toHaveLength(0);
  });

  it("refuses an expired link", async () => {
    const { app, db, sent } = await setup();
    await agent(app).a.post("/api/v1/auth/password-reset").send({ email: "ada@example.org" });
    await db.kysely.updateTable("password_resets").set({ expires_at: db.ts(new Date(Date.now() - 1000)) }).execute();
    const r = await agent(app).a.post("/api/v1/auth/password-reset/confirm").send({ token: tokenIn(sent[0]!), password: NEW });
    expect(r.status).toBe(422);
  });

  it("says that only the operator can help when no mail is sent", async () => {
    const { app, db, sent } = await setup("log");
    expect((await agent(app).a.get("/api/v1/auth/status")).body.passwordReset).toBe("operator");
    expect((await agent(app).a.post("/api/v1/auth/password-reset").send({ email: "ada@example.org" })).status).toBe(202);
    expect(sent).toHaveLength(0);
    expect(await db.kysely.selectFrom("password_resets").selectAll().execute()).toHaveLength(0);
  });

  it("limits how many links one address can request", async () => {
    const { app } = await setup();
    const visitor = agent(app);
    const statuses: number[] = [];
    for (let i = 0; i < 30; i++) statuses.push((await visitor.a.post("/api/v1/auth/password-reset").send({ email: "ada@example.org" })).status);
    expect(statuses).toContain(429);
  });
});

describe("deleting the account", () => {
  it("removes the person and everything that is theirs", async () => {
    const { app, db } = await setup();
    const bob = agent(app);
    await bob.register("bob@example.org");
    await bob.post("/api/v1/projects", { name: "Bob's project" });
    await bob.post("/api/v1/tasks", { title: "Bob's task" });
    expect((await bob.a.delete("/api/v1/me").send({ email: "bob@example.org", password: PASSWORD })).status).toBe(403);
    expect((await bob.del("/api/v1/me").send({ email: "ada@example.org", password: PASSWORD })).status).toBe(422);
    expect((await bob.del("/api/v1/me").send({ email: "bob@example.org", password: "wrong" })).status).toBe(422);
    expect((await bob.del("/api/v1/me").send({ email: "bob@example.org", password: PASSWORD })).status).toBe(204);
    expect((await bob.get("/api/v1/me")).status).toBe(401);
    for (const table of ["projects", "tasks", "search_index"] as const) {
      expect(await db.kysely.selectFrom(table).selectAll().execute(), table).toHaveLength(0);
    }
    expect(await db.kysely.selectFrom("users").select("email").execute()).toEqual([{ email: "ada@example.org" }]);
  });

  it("keeps the last administrator", async () => {
    const { me } = await setup();
    expect((await me.del("/api/v1/me").send({ email: "ada@example.org", password: PASSWORD })).status).toBe(409);
  });
});

describe("access tokens", () => {
  it("can read the account but not change or delete it", async () => {
    const { app, me } = await setup();
    const token = (await me.post("/api/v1/tokens", { name: "cli", scope: "full", expiresInDays: 1 })).body.token as string;
    const bearer = { authorization: `Bearer ${token}` };
    const a = agent(app).a;
    expect((await a.get("/api/v1/me").set(bearer)).status).toBe(200);
    expect((await a.patch("/api/v1/me").set(bearer).send({ name: "x" })).status).toBe(403);
    expect((await a.post("/api/v1/me/password").set(bearer).send({ currentPassword: PASSWORD, password: NEW })).status).toBe(403);
    expect((await a.delete("/api/v1/me").set(bearer).send({ email: "ada@example.org", password: PASSWORD })).status).toBe(403);
  });
});

describe("language of messages", () => {
  it("writes to each account in its own language", async () => {
    const sent: { to: string; subject: string; text: string }[] = [];
    const app = (await readyApp("open", { deps: { mailer: { send: async (m) => void sent.push(m as never) } } })).app;
    const a = agent(app);
    await a.register("lang@example.org");
    await a.post("/api/v1/notifications/test-email", {}).expect((r) => expect(r.status).toBeLessThan(300));
    await a.patch("/api/v1/me", { language: "en" }).expect(200);
    await a.post("/api/v1/notifications/test-email", {}).expect((r) => expect(r.status).toBeLessThan(300));
    await app.close();
    expect(sent).toHaveLength(2);
    expect(sent[0]!.text).not.toBe(sent[1]!.text);
    expect(sent[1]!.text).not.toMatch(/Einstellungen|Benachrichtigung/);
  });
});
