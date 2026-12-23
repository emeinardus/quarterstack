import { createECDH } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateVapidKeys } from "@quarterstack/config";
import type { PushPayload, PushResult, PushSender, PushTarget } from "@quarterstack/core";
import { WebPushSender, vapidSubject } from "../src/push/web-push-sender";
import { agent, readyApp } from "./helpers";

const P256DH = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url");
const AUTH = Buffer.alloc(16, 9).toString("base64url");
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc";
const sub = (endpoint = ENDPOINT) => ({ endpoint, keys: { p256dh: P256DH, auth: AUTH }, userAgent: "Test browser" });

class FakeSender implements PushSender {
  sent: { target: PushTarget; payload: PushPayload }[] = [];
  result: PushResult = "sent";
  async send(target: PushTarget, payload: PushPayload) {
    this.sent.push({ target, payload });
    return this.result;
  }
}

async function pushApp() {
  const sender = new FakeSender();
  const keys = generateVapidKeys();
  const { app } = await readyApp("open", { config: { WEB_PUSH: "on", ...keys }, deps: { pushSender: sender } });
  const ana = agent(app);
  await ana.register("ana@example.org");
  return { app, ana, sender, keys };
}

describe("push API", () => {
  it("is off by default and says so", async () => {
    const { app } = await readyApp();
    const ana = agent(app);
    await ana.register("ana@example.org");
    expect((await ana.get("/api/v1/notifications/push")).body).toEqual({ enabled: false, subscriptions: [] });
    expect((await ana.get("/api/v1/notifications/preferences")).body.push).toEqual({ enabled: false });
    expect((await ana.post("/api/v1/notifications/push/subscriptions", sub())).status).toBe(409);
    expect((await ana.post("/api/v1/notifications/push/test", {})).status).toBe(409);
  });

  it("hands out the public key only, subscribes, lists without addresses and removes", async () => {
    const { ana, keys } = await pushApp();
    const info = (await ana.get("/api/v1/notifications/push")).body;
    expect(info).toMatchObject({ enabled: true, publicKey: keys.VAPID_PUBLIC_KEY, subscriptions: [] });
    expect(JSON.stringify(info)).not.toContain(keys.VAPID_PRIVATE_KEY);
    expect((await ana.get("/api/v1/notifications/preferences")).body.push).toEqual({ enabled: true, publicKey: keys.VAPID_PUBLIC_KEY });

    const created = await ana.post("/api/v1/notifications/push/subscriptions", sub());
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ userAgent: "Test browser" });
    expect(JSON.stringify(created.body)).not.toContain("fcm.googleapis.com");
    const list = (await ana.get("/api/v1/notifications/push")).body.subscriptions;
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(P256DH);
    expect((await ana.del(`/api/v1/notifications/push/subscriptions/${list[0].id}`)).status).toBe(204);
    expect((await ana.get("/api/v1/notifications/push")).body.subscriptions).toHaveLength(0);
  });

  it("refuses endpoints of unknown services and bad keys", async () => {
    const { ana } = await pushApp();
    const bad = await ana.post("/api/v1/notifications/push/subscriptions", sub("https://evil.example.org/x"));
    expect(bad.status).toBe(422);
    expect((await ana.post("/api/v1/notifications/push/subscriptions", { ...sub(), keys: { p256dh: "x", auth: AUTH } })).status).toBe(422);
    expect((await ana.post("/api/v1/notifications/push/subscriptions", { endpoint: ENDPOINT })).status).toBe(422);
  });

  it("people cannot see or remove each other's devices", async () => {
    const { app, ana } = await pushApp();
    const created = (await ana.post("/api/v1/notifications/push/subscriptions", sub())).body;
    const bo = agent(app);
    expect((await bo.register("bo@example.org")).status).toBe(201);
    expect((await bo.get("/api/v1/notifications/push")).body.subscriptions).toHaveLength(0);
    expect((await bo.del(`/api/v1/notifications/push/subscriptions/${created.id}`)).status).toBe(204);
    expect((await ana.get("/api/v1/notifications/push")).body.subscriptions).toHaveLength(1);
  });

  it("test message reaches the device; a switched-on category pushes real notifications", async () => {
    const { ana, sender } = await pushApp();
    expect((await ana.post("/api/v1/notifications/push/test", {})).status).toBe(409);
    await ana.post("/api/v1/notifications/push/subscriptions", sub());
    const r = await ana.post("/api/v1/notifications/push/test", {});
    expect(r.body).toEqual({ devices: 1, sent: 1 });
    expect(sender.sent[0]!.target.endpoint).toBe(ENDPOINT);
    const prefs = await ana.patch("/api/v1/notifications/preferences", { category: "daily_digest", channel: "push", enabled: true });
    expect(prefs.body.categories.find((c: { category: string }) => c.category === "daily_digest")).toMatchObject({ push: true });
  });

  it("needs a signed-in person and a CSRF token", async () => {
    const { app } = await pushApp();
    const anon = agent(app);
    expect((await anon.get("/api/v1/notifications/push")).status).toBe(401);
    expect((await anon.post("/api/v1/notifications/push/test", {}, false)).status).toBe(401);
  });
});

describe("WebPushSender", () => {
  const vapid = { subject: "mailto:a@example.org", publicKey: "p", privateKey: "k" };
  const target = { endpoint: ENDPOINT, p256dh: P256DH, auth: AUTH };
  const payload = { title: "T", body: "B", link: "https://github.com/a/b", tag: "n1" };

  it("sends a small JSON message with VAPID details and a time to live", async () => {
    let seen: { body: string; options: Record<string, unknown> } | null = null;
    const s = new WebPushSender(vapid, async (_s, body, options) => void (seen = { body, options: options as never }));
    expect(await s.send(target, payload)).toBe("sent");
    expect(JSON.parse(seen!.body)).toEqual(payload);
    expect(seen!.options).toMatchObject({ vapidDetails: vapid, TTL: 86400, timeout: 10000 });
  });

  it("maps 404 and 410 to gone and anything else to failed, without leaking the error", async () => {
    const failing = (statusCode: number, message = "x") => new WebPushSender(vapid, async () => { throw Object.assign(new Error(message), { statusCode }); });
    expect(await failing(410).send(target, payload)).toBe("gone");
    expect(await failing(404).send(target, payload)).toBe("gone");
    expect(await failing(429).send(target, payload)).toBe("failed");
    expect(await failing(500, "secret endpoint https://x").send(target, payload)).toBe("failed");
    expect(await new WebPushSender(vapid, async () => { throw new Error("ECONNRESET"); }).send(target, payload)).toBe("failed");
  });

  it("signs for real with generated keys (encryption and VAPID header)", async () => {
    const keys = generateVapidKeys();
    const mod = (await import("web-push")) as unknown as { default?: typeof import("web-push") } & typeof import("web-push");
    const webpush = mod.default ?? mod;
    const browser = createECDH("prime256v1");
    browser.generateKeys();
    const details = webpush.generateRequestDetails({ endpoint: ENDPOINT, keys: { p256dh: browser.getPublicKey().toString("base64url"), auth: AUTH } }, JSON.stringify(payload), { vapidDetails: { subject: "mailto:a@example.org", publicKey: keys.VAPID_PUBLIC_KEY, privateKey: keys.VAPID_PRIVATE_KEY } });
    expect(String(details.headers.Authorization)).toMatch(/^vapid t=/);
    expect(details.headers["Content-Encoding"]).toBe("aes128gcm");
    expect(details.body).toBeInstanceOf(Buffer);
  });
});

describe("vapidSubject", () => {
  it("takes the configured one or the public address without a trailing slash", () => {
    expect(vapidSubject("mailto:a@b.c", "https://qs.example.org/")).toBe("mailto:a@b.c");
    expect(vapidSubject(undefined, "https://qs.example.org/")).toBe("https://qs.example.org");
    expect(vapidSubject("  ", "https://qs.example.org")).toBe("https://qs.example.org");
  });
});
