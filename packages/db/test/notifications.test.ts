import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NotificationService, ulid, type MailMessage, type Mailer, type User, type UserId } from "@quarterstack/core";
import { createDb, migrateToLatest, SqlNotificationRepository, SqlPreferenceRepository, SqlUserRepository, type Db } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

class FakeMailer implements Mailer {
  sent: MailMessage[] = [];
  fail: Error | null = null;
  async send(m: MailMessage) {
    if (this.fail) throw this.fail;
    this.sent.push(m);
    return { id: "m" };
  }
}

describe.each(dialects)("notifications on %s", (_n, url) => {
  let db: Db;
  let a: UserId;
  let b: UserId;
  let now = new Date(Date.UTC(2026, 11, 21, 8));
  const mailer = new FakeMailer();
  let service: NotificationService;
  let sending = true;

  async function user(name: string): Promise<UserId> {
    const u: User = { id: ulid() as UserId, email: `${name}-${ulid()}@example.org`, name, role: "admin", passwordHash: "x", timezone: "UTC", createdAt: new Date(), updatedAt: new Date() };
    await new SqlUserRepository(db).save(u);
    return u.id;
  }
  const input = (key: string, extra = {}) => ({ category: "assigned" as const, dedupKey: key, title: `T ${key}`, body: "body", link: "https://github.com/a/b/issues/1", ...extra });

  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
    a = await user("Ana");
    b = await user("Bo");
    const settings = { language: "en" as const, get mailSends() { return sending; }, settingsUrl: "https://qs.example.org/notifications" };
    service = new NotificationService(new SqlNotificationRepository(db), new SqlPreferenceRepository(db), new SqlUserRepository(db), mailer, { now: () => (now = new Date(now.getTime() + 1000)) }, settings);
  });
  afterAll(async () => db.close());

  it("starts with the inbox on and e-mail off", async () => {
    expect(await service.preferences(a)).toEqual([
      { category: "pull_request_opened", app: true, email: false, push: false },
      { category: "assigned", app: true, email: false, push: false },
      { category: "repository_problem", app: true, email: false, push: false },
      { category: "daily_digest", app: true, email: false, push: false },
      { category: "usage_warning", app: true, email: false, push: false },
      { category: "review_done", app: true, email: false, push: false },
    ]);
    await service.notify(a, input("k1"));
    const { items, unread } = await service.list(a);
    expect(items.map((i) => i.title)).toEqual(["T k1"]);
    expect(unread).toBe(1);
    expect(mailer.sent).toHaveLength(0);
  });

  it("creates nothing the second time for the same event", async () => {
    await service.notify(a, input("k1", { title: "again" }));
    expect((await service.list(a)).items).toHaveLength(1);
    await service.notify(b, input("k1"));
    expect((await service.list(b)).items).toHaveLength(1);
  });

  it("keeps people apart and marks read", async () => {
    await service.notify(a, input("k2"));
    const { items } = await service.list(a);
    expect(items.map((i) => i.dedupKey)).toEqual(["k2", "k1"]);
    expect(await service.markRead(b, [items[0]!.id])).toBe(1);
    expect((await service.list(a)).unread).toBe(2);
    expect(await service.markRead(a, [items[0]!.id])).toBe(1);
    expect((await service.list(a, { unreadOnly: true })).items.map((i) => i.dedupKey)).toEqual(["k1"]);
    expect(await service.markRead(a)).toBe(0);
    await expect(service.markRead(a, Array(201).fill("x"))).rejects.toMatchObject({ type: "validation" });
  });

  it("sends e-mail when switched on and logs the attempt", async () => {
    await service.setPreference(a, "assigned", "email", true);
    await service.notify(a, input("k3", { title: "Ping <b>" }));
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({ subject: "Ping <b>" });
    expect(mailer.sent[0]!.html).toContain("Ping &lt;b&gt;");
    expect(mailer.sent[0]!.to).toMatch(/^ana-/);
    expect((await service.deliveries(a))[0]).toMatchObject({ status: "sent", error: null, title: "Ping <b>" });
    // the same event again sends nothing
    await service.notify(a, input("k3"));
    expect(mailer.sent).toHaveLength(1);
    expect(await service.deliveries(b)).toEqual([]);
  });

  it("notes a failed send without the error text of the server", async () => {
    mailer.fail = new Error("mail: the mail server could not be reached (check SMTP_URL)");
    await service.notify(a, input("k4"));
    expect((await service.deliveries(a))[0]).toMatchObject({ status: "failed", error: "the mail server could not be reached (check SMTP_URL)" });
    mailer.fail = new Error("535 password hunter2 wrong");
    await service.notify(a, input("k5"));
    const d = (await service.deliveries(a))[0]!;
    expect(d).toMatchObject({ status: "failed", error: "the mail could not be sent" });
    expect((await service.list(a)).items.map((i) => i.dedupKey)).toContain("k5");
    mailer.fail = null;
  });

  it("marks mails as skipped while the driver only logs", async () => {
    sending = false;
    await service.notify(a, input("k6"));
    expect((await service.deliveries(a))[0]).toMatchObject({ status: "skipped", error: "MAIL_DRIVER=log: not sent" });
    expect(await service.sendTest(a)).toEqual({ sent: false });
    sending = true;
  });

  it("e-mail only: no inbox entry but still a record; everything off: nothing", async () => {
    await service.setPreference(b, "assigned", "app", false);
    await service.setPreference(b, "assigned", "email", true);
    await service.notify(b, input("m1"));
    expect((await service.list(b)).items.map((i) => i.dedupKey)).toEqual(["k1"]);
    expect((await service.deliveries(b))[0]).toMatchObject({ status: "sent" });
    await service.setPreference(b, "assigned", "email", false);
    await service.notify(b, input("m2"));
    expect(mailer.sent.filter((m) => m.to.startsWith("bo-"))).toHaveLength(1);
    expect((await service.deliveries(b))).toHaveLength(1);
  });

  it("checks what it is told to change", async () => {
    await expect(service.setPreference(a, "nonsense", "app", true)).rejects.toMatchObject({ type: "validation" });
    await expect(service.setPreference(a, "assigned", "pigeon", true)).rejects.toMatchObject({ type: "validation" });
    await expect(service.setPreference(a, "assigned", "app", "yes")).rejects.toMatchObject({ type: "validation" });
    const rows = await service.setPreference(a, "assigned", "email", false);
    expect(rows.find((r) => r.category === "assigned")).toMatchObject({ app: true, email: false, push: false });
  });

  it("sends a test mail to the person's own address", async () => {
    const before = mailer.sent.length;
    expect(await service.sendTest(a)).toEqual({ sent: true });
    expect(mailer.sent).toHaveLength(before + 1);
    expect(mailer.sent.at(-1)!.to).toMatch(/^ana-/);
    mailer.fail = new Error("mail: the mail server could not be reached (check SMTP_URL)");
    await expect(service.sendTest(a)).rejects.toMatchObject({ type: "upstream", message: "the mail server could not be reached (check SMTP_URL)" });
    mailer.fail = null;
  });
});
