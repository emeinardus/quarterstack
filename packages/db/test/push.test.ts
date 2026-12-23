import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NotificationService, PushService, endpointFingerprint, refuseEndpoint, ulid, type PushPayload, type PushResult, type PushSender, type PushTarget, type User, type UserId } from "@quarterstack/core";
import { createDb, migrateToLatest, SqlNotificationRepository, SqlPreferenceRepository, SqlPushSubscriptionRepository, SqlUserRepository, type Db } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

const P256DH = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url");
const AUTH = Buffer.alloc(16, 9).toString("base64url");
const HOSTS = ["fcm.googleapis.com", "push.apple.com"];

class FakeSender implements PushSender {
  sent: { target: PushTarget; payload: PushPayload }[] = [];
  result: PushResult | "throw" = "sent";
  async send(target: PushTarget, payload: PushPayload) {
    if (this.result === "throw") throw new Error("boom");
    this.sent.push({ target, payload });
    return this.result;
  }
}

describe("refuseEndpoint", () => {
  it("accepts allowed https hosts and their subdomains", () => {
    expect(refuseEndpoint("https://fcm.googleapis.com/fcm/send/abc", HOSTS)).toBeNull();
    expect(refuseEndpoint("https://web.push.apple.com/QZ", HOSTS)).toBeNull();
  });
  it("refuses everything else", () => {
    for (const e of ["http://fcm.googleapis.com/x", "https://evil.example.org/x", "https://fcm.googleapis.com.evil.org/x", "https://user:pw@fcm.googleapis.com/x", "https://127.0.0.1/x", "https://localhost/x", "https://[::1]/x", "https://10.0.0.5/x", "https://db.internal/x", "not a url", "https://" + "a".repeat(2100) + ".com"]) {
      expect(refuseEndpoint(e, HOSTS), e).not.toBeNull();
      expect(refuseEndpoint(e, ["*"]) !== null || e.startsWith("https://evil") || e.startsWith("https://fcm.googleapis.com.evil"), e).toBe(true);
    }
  });
  it("star allows any public https host but still no private ones", () => {
    expect(refuseEndpoint("https://up.example.org/x", ["*"])).toBeNull();
    expect(refuseEndpoint("https://192.168.1.2/x", ["*"])).not.toBeNull();
    expect(refuseEndpoint("https://nas.local/x", ["*"])).not.toBeNull();
  });
});

describe.each(dialects)("web push on %s", (_n, url) => {
  let db: Db;
  let a: UserId;
  let b: UserId;
  const sender = new FakeSender();
  let push: PushService;
  let notifications: NotificationService;
  const ep = (n: string) => `https://fcm.googleapis.com/fcm/send/${n}`;

  async function user(name: string): Promise<UserId> {
    const u: User = { id: ulid() as UserId, email: `${name}-${ulid()}@example.org`, name, role: "admin", passwordHash: "x", timezone: "UTC", createdAt: new Date(), updatedAt: new Date() };
    await new SqlUserRepository(db).save(u);
    return u.id;
  }

  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
    a = await user("Ana");
    b = await user("Bo");
    push = new PushService(new SqlPushSubscriptionRepository(db), sender, { now: () => new Date() }, { publicKey: "pub", allowedHosts: HOSTS });
    const mailer = { send: async () => ({ id: "m" }) };
    notifications = new NotificationService(new SqlNotificationRepository(db), new SqlPreferenceRepository(db), new SqlUserRepository(db), mailer, { now: () => new Date() }, { language: "en", mailSends: false, settingsUrl: null }, push);
  });
  afterAll(() => db.close());

  it("subscribes, lists without secrets, replaces the same endpoint", async () => {
    const s = await push.subscribe(a, { endpoint: ep("1"), p256dh: P256DH, auth: AUTH, userAgent: "Firefox\n 130" });
    expect(s.userAgent).toBe("Firefox  130");
    const again = await push.subscribe(a, { endpoint: ep("1"), p256dh: P256DH, auth: AUTH });
    expect(again.id).toBe(s.id);
    const list = await push.list(a);
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain("fcm.googleapis.com");
    expect(JSON.stringify(list)).not.toContain(P256DH);
    expect(list[0]!.fingerprint).toBe(endpointFingerprint(ep("1")));
    expect(list[0]!.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(await push.list(b)).toHaveLength(0);
  });

  it("validates endpoint and keys", async () => {
    await expect(push.subscribe(a, { endpoint: "https://evil.example.org/x", p256dh: P256DH, auth: AUTH })).rejects.toMatchObject({ type: "validation" });
    await expect(push.subscribe(a, { endpoint: ep("2"), p256dh: "short", auth: AUTH })).rejects.toMatchObject({ type: "validation" });
    await expect(push.subscribe(a, { endpoint: ep("2"), p256dh: P256DH, auth: "x" })).rejects.toMatchObject({ type: "validation" });
    await expect(push.subscribe(a, { endpoint: 5, p256dh: P256DH, auth: AUTH })).rejects.toMatchObject({ type: "validation" });
  });

  it("limits the devices per person but lets a known one refresh", async () => {
    const c = await user("Cy");
    for (let i = 0; i < 10; i++) await push.subscribe(c, { endpoint: ep(`c${i}`), p256dh: P256DH, auth: AUTH });
    await expect(push.subscribe(c, { endpoint: ep("c-extra"), p256dh: P256DH, auth: AUTH })).rejects.toMatchObject({ type: "conflict" });
    await expect(push.subscribe(c, { endpoint: ep("c3"), p256dh: P256DH, auth: AUTH })).resolves.toBeTruthy();
  });

  it("only the owner can remove a device", async () => {
    const d = await user("Di");
    const s = await push.subscribe(d, { endpoint: ep("d1"), p256dh: P256DH, auth: AUTH });
    await push.unsubscribe(a, s.id);
    expect(await push.list(d)).toHaveLength(1);
    await push.unsubscribe(d, s.id);
    expect(await push.list(d)).toHaveLength(0);
  });

  it("test message reaches every device; none is a conflict", async () => {
    const e = await user("Ed");
    await expect(push.test(e, { title: "t", body: "b", link: null, tag: "x" })).rejects.toMatchObject({ type: "conflict" });
    await push.subscribe(e, { endpoint: ep("e1"), p256dh: P256DH, auth: AUTH });
    await push.subscribe(e, { endpoint: ep("e2"), p256dh: P256DH, auth: AUTH });
    sender.sent = [];
    expect(await push.test(e, { title: "t", body: "b", link: null, tag: "x" })).toEqual({ devices: 2, sent: 2 });
    expect(sender.sent.map((s) => s.target.endpoint).sort()).toEqual([ep("e1"), ep("e2")]);
  });

  it("drops gone subscriptions and subscriptions that fail too often", async () => {
    const f = await user("Fay");
    await push.subscribe(f, { endpoint: ep("f1"), p256dh: P256DH, auth: AUTH });
    sender.result = "gone";
    await push.deliver(f, { title: "t", body: "b", link: null, tag: "x" });
    expect(await push.list(f)).toHaveLength(0);

    await push.subscribe(f, { endpoint: ep("f2"), p256dh: P256DH, auth: AUTH });
    sender.result = "failed";
    for (let i = 0; i < 9; i++) await push.deliver(f, { title: "t", body: "b", link: null, tag: "x" });
    expect(await push.list(f)).toHaveLength(1);
    sender.result = "throw";
    await push.deliver(f, { title: "t", body: "b", link: null, tag: "x" });
    expect(await push.list(f)).toHaveLength(0);
    sender.result = "sent";
  });

  it("a notification goes to the devices only when the person switched push on", async () => {
    const g = await user("Gus");
    await push.subscribe(g, { endpoint: ep("g1"), p256dh: P256DH, auth: AUTH });
    const input = (key: string) => ({ category: "assigned" as const, dedupKey: key, title: "Issue for you", body: "Fix  the\nbug", link: "https://github.com/a/b/issues/1" });
    sender.sent = [];
    await notifications.notify(g, input("n1"));
    expect(sender.sent).toHaveLength(0);

    await notifications.setPreference(g, "assigned", "push", true);
    await notifications.notify(g, input("n2"));
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]!.payload).toMatchObject({ title: "Issue for you", body: "Fix the bug", link: "https://github.com/a/b/issues/1" });

    await notifications.notify(g, input("n2"));
    expect(sender.sent).toHaveLength(1);

    await notifications.setPreference(g, "assigned", "app", false);
    await notifications.notify(g, input("n3"));
    expect(sender.sent).toHaveLength(2);
    expect((await notifications.list(g)).items.map((i) => i.dedupKey)).not.toContain("n3");
  });

  it("never pushes a link that is not http(s)", async () => {
    const h = await user("Hal");
    await push.subscribe(h, { endpoint: ep("h1"), p256dh: P256DH, auth: AUTH });
    await notifications.setPreference(h, "assigned", "push", true);
    sender.sent = [];
    await notifications.notify(h, { category: "assigned", dedupKey: "x", title: "t", body: "b", link: "javascript:alert(1)" });
    expect(sender.sent[0]!.payload.link).toBeNull();
  });

  it("push preferences have no effect without push on the instance", async () => {
    const i = await user("Ivo");
    const off = new NotificationService(new SqlNotificationRepository(db), new SqlPreferenceRepository(db), new SqlUserRepository(db), { send: async () => ({ id: "m" }) }, { now: () => new Date() }, { language: "en", mailSends: false, settingsUrl: null });
    await off.setPreference(i, "assigned", "push", true);
    sender.sent = [];
    await off.notify(i, { category: "assigned", dedupKey: "y", title: "t", body: "b" });
    expect(sender.sent).toHaveLength(0);
  });
});
