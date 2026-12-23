// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto";
import type { Mailer, MailMessage } from "@quarterstack/core";
import nodemailer from "nodemailer";
import type { AppLogger } from "../logger";

/**
 * Errors thrown here start with "mail:" and carry words that are safe to show to the person
 * (the core keeps only those). Server answers, addresses and keys never go into them.
 */
const fail = (why: string) => new Error(`mail: ${why}`);

/** Does not send. For trying things out; says that a mail would have gone out, never what was in it. */
export class LogMailer implements Mailer {
  constructor(private readonly log: AppLogger) {}
  async send(message: MailMessage) {
    const id = randomUUID();
    this.log.info({ mailId: id, subjectLength: message.subject.length }, "mail not sent (MAIL_DRIVER=log)");
    return { id };
  }
}

export class SmtpMailer implements Mailer {
  private readonly transport;
  constructor(url: string, private readonly from: string) {
    // Timeouts go in as URL options, which nodemailer reads; the person's own options in SMTP_URL win.
    const u = new URL(url);
    for (const [k, v] of [["connectionTimeout", "8000"], ["greetingTimeout", "8000"], ["socketTimeout", "10000"]] as const) if (!u.searchParams.has(k)) u.searchParams.set(k, v);
    this.transport = nodemailer.createTransport(u.toString());
  }
  async send(m: MailMessage) {
    try {
      const r = await this.transport.sendMail({ from: this.from, to: m.to, subject: m.subject, text: m.text, html: m.html });
      return { id: String(r.messageId ?? randomUUID()) };
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "EAUTH") throw fail("the mail server rejected the login (check SMTP_URL)");
      if (code === "ECONNECTION" || code === "ETIMEDOUT" || code === "ESOCKET" || code === "EDNS") throw fail("the mail server could not be reached (check SMTP_URL)");
      throw fail("the mail server did not accept the message");
    }
  }
}

type Fetch = typeof fetch;

/** Resend and Postmark: one JSON request with a key, nothing else. */
export class HttpMailer implements Mailer {
  constructor(
    private readonly provider: "resend" | "postmark",
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchFn: Fetch = fetch,
  ) {}

  async send(m: MailMessage) {
    const resend = this.provider === "resend";
    const request: { url: string; headers: Record<string, string>; body: object } = resend
      ? { url: "https://api.resend.com/emails", headers: { authorization: `Bearer ${this.apiKey}` }, body: { from: this.from, to: [m.to], subject: m.subject, text: m.text, html: m.html } }
      : { url: "https://api.postmarkapp.com/email", headers: { "x-postmark-server-token": this.apiKey }, body: { From: this.from, To: m.to, Subject: m.subject, TextBody: m.text, HtmlBody: m.html, MessageStream: "outbound" } };
    let res: Response;
    try {
      res = await this.fetchFn(request.url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", ...request.headers }, body: JSON.stringify(request.body), signal: AbortSignal.timeout(8000) });
    } catch {
      throw fail(`${this.provider} could not be reached`);
    }
    if (res.status === 401 || res.status === 403) throw fail(`${this.provider} rejected the API key (check MAIL_API_KEY)`);
    if (!res.ok) throw fail(`${this.provider} did not accept the message (HTTP ${res.status})`);
    const body = (await res.json().catch(() => ({}))) as { id?: string; MessageID?: string };
    return { id: String(body.id ?? body.MessageID ?? randomUUID()) };
  }
}

export interface MailConfig {
  MAIL_DRIVER: "log" | "smtp" | "postmark" | "resend";
  MAIL_FROM: string;
  SMTP_URL?: string | undefined;
  MAIL_API_KEY?: string | undefined;
}

export function createMailer(c: MailConfig, log: AppLogger): Mailer {
  if (c.MAIL_DRIVER === "smtp" && c.SMTP_URL) return new SmtpMailer(c.SMTP_URL, c.MAIL_FROM);
  if ((c.MAIL_DRIVER === "resend" || c.MAIL_DRIVER === "postmark") && c.MAIL_API_KEY) return new HttpMailer(c.MAIL_DRIVER, c.MAIL_API_KEY, c.MAIL_FROM);
  return new LogMailer(log);
}
