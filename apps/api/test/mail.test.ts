import { describe, expect, it } from "vitest";
import { renderNotificationMail, safeMailError } from "@quarterstack/core";
import { createMailer, HttpMailer, LogMailer, SmtpMailer } from "../src/mail/mailers";

const msg = { to: "ana@example.org", subject: "Hi", text: "t", html: "<p>t</p>" };
const reply = (status: number, body: unknown = {}) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("HTTP mail providers", () => {
  it("sends through Resend with a bearer key", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const m = new HttpMailer("resend", "re_key", "QS <qs@example.org>", (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return reply(200, { id: "r-1" })();
    }) as never);
    expect(await m.send(msg)).toEqual({ id: "r-1" });
    expect(seen!.url).toBe("https://api.resend.com/emails");
    expect((seen!.init.headers as Record<string, string>).authorization).toBe("Bearer re_key");
    expect(JSON.parse(seen!.init.body as string)).toMatchObject({ from: "QS <qs@example.org>", to: ["ana@example.org"], subject: "Hi" });
  });

  it("sends through Postmark with a server token", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const m = new HttpMailer("postmark", "pm_key", "qs@example.org", (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return reply(200, { MessageID: "p-1" })();
    }) as never);
    expect(await m.send(msg)).toEqual({ id: "p-1" });
    expect(seen!.url).toBe("https://api.postmarkapp.com/email");
    expect((seen!.init.headers as Record<string, string>)["x-postmark-server-token"]).toBe("pm_key");
    expect(JSON.parse(seen!.init.body as string)).toMatchObject({ From: "qs@example.org", To: "ana@example.org", TextBody: "t" });
  });

  it("explains failures without the key or the provider's answer", async () => {
    const key = "re_SECRETKEY";
    const rejected = new HttpMailer("resend", key, "a@b.c", reply(401, { message: `bad ${key}` }) as never);
    const err1 = await rejected.send(msg).catch((e) => e);
    expect(safeMailError(err1)).toBe("resend rejected the API key (check MAIL_API_KEY)");
    const broken = new HttpMailer("postmark", key, "a@b.c", reply(500, { Message: key }) as never);
    expect(safeMailError(await broken.send(msg).catch((e) => e))).toBe("postmark did not accept the message (HTTP 500)");
    const offline = new HttpMailer("resend", key, "a@b.c", (async () => {
      throw new Error(`ECONNRESET ${key}`);
    }) as never);
    const err3 = await offline.send(msg).catch((e) => e);
    expect(safeMailError(err3)).toBe("resend could not be reached");
    expect(JSON.stringify([err1.message, err3.message])).not.toContain(key);
  });
});

describe("other mailers", () => {
  it("log mailer never writes the address or text", async () => {
    const lines: string[] = [];
    const log = { info: (o: object | string) => lines.push(JSON.stringify(o)), debug() {}, warn() {}, error() {} } as never;
    await new LogMailer(log).send({ ...msg, subject: "Secret subject", text: "Secret text" });
    expect(lines.join("")).not.toMatch(/ana@example|Secret/);
  });

  it("smtp reports an unreachable server in plain words", async () => {
    const m = new SmtpMailer("smtp://user:hunter2@127.0.0.1:1", "qs@example.org");
    const err = await m.send(msg).catch((e) => e);
    expect(safeMailError(err)).toBe("the mail server could not be reached (check SMTP_URL)");
    expect(String(err.message)).not.toContain("hunter2");
  });

  it("picks the mailer from the configuration and falls back to log", () => {
    const log = { info() {}, debug() {}, warn() {}, error() {} } as never;
    expect(createMailer({ MAIL_DRIVER: "log", MAIL_FROM: "x" }, log)).toBeInstanceOf(LogMailer);
    expect(createMailer({ MAIL_DRIVER: "smtp", MAIL_FROM: "x", SMTP_URL: "smtp://h" }, log)).toBeInstanceOf(SmtpMailer);
    expect(createMailer({ MAIL_DRIVER: "resend", MAIL_FROM: "x", MAIL_API_KEY: "k" }, log)).toBeInstanceOf(HttpMailer);
    expect(createMailer({ MAIL_DRIVER: "postmark", MAIL_FROM: "x" }, log)).toBeInstanceOf(LogMailer);
  });
});

describe("mail text", () => {
  it("escapes everything and only links web addresses", () => {
    const m = renderNotificationMail("a@b.c", "<b>Ana</b>", { title: "A <script>x</script>\r\nB", body: "x & y", link: "https://github.com/a/b/pull/1?x=\"1\"" }, "en", "https://qs.example.org/notifications");
    expect(m.subject).toBe("A <script>x</script> B");
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;b&gt;Ana&lt;/b&gt;");
    expect(m.html).toContain("x &amp; y");
    expect(m.html).toContain("&quot;1&quot;");
    expect(m.text).toContain("Open: https://github.com/a/b/pull/1");
    const bad = renderNotificationMail("a@b.c", "Ana", { title: "t", body: "b", link: "javascript:alert(1)" }, "de", null);
    expect(bad.html).not.toContain("href");
    expect(bad.text).toContain("Hallo Ana");
    expect(bad.text).not.toContain("javascript");
  });
});
