// SPDX-License-Identifier: AGPL-3.0-only
import { languageOf, type LanguageSettings } from "./language-of";
import { DEFAULT_CHANNELS, NOTIFICATION_CATEGORIES, NOTIFICATION_CHANNELS, type EmailDelivery, type Notification, type NotificationCategory, type NotificationChannel, type NotificationInput, type Notifier } from "../domain/notification";
import { ulid, type NotificationId, type UserId } from "../domain/ids";
import { invalid, notFound, upstream } from "../errors";
import type { Clock, Mailer } from "../ports/infrastructure";
import type { PushDelivery } from "../ports/push";
import { pushPayload } from "./push-service";
import type { FocusRepository, NotificationRepository, PreferenceRepository, UserRepository } from "../ports/repositories";
import { renderNotificationMail, texts, type Language } from "./mail-templates";


export interface NotificationSettings extends LanguageSettings {
  /** True when the mail driver really sends (not "log"). */
  mailSends: boolean;
  /** Where people change their settings, for the mail footer; null when unknown. */
  settingsUrl: string | null;
}

export interface PreferenceRow {
  category: NotificationCategory;
  app: boolean;
  email: boolean;
  push: boolean;
}

/** Creates notifications, decides where they go and keeps the inbox. */
export class NotificationService implements Notifier {
  constructor(
    private readonly notifications: NotificationRepository,
    private readonly prefs: PreferenceRepository,
    private readonly users: UserRepository,
    private readonly mailer: Mailer,
    private readonly clock: Clock,
    private readonly settings: NotificationSettings,
    /** Null when WEB_PUSH is off. */
    private readonly push: PushDelivery | null = null,
    /** Null: no focus blocks. */
    private readonly focusStore: FocusRepository | null = null,
  ) {}

  /** Same key twice creates nothing the second time, so a repeated webhook delivery is harmless. */
  async notify(userId: UserId, input: NotificationInput): Promise<void> {
    const channels = await this.channelsFor(userId, input.category);
    if (!channels.app && !channels.email && !channels.push) return;
    const n: Notification = {
      id: ulid() as NotificationId,
      userId,
      category: input.category,
      title: input.title.slice(0, 200),
      body: input.body.slice(0, 4000),
      link: input.link ?? null,
      dedupKey: input.dedupKey.slice(0, 200),
      inApp: channels.app,
      createdAt: this.clock.now(),
      readAt: null,
    };
    if (!(await this.notifications.insert(n))) return;
    // During a focus block nothing interrupts: the mail waits, no push is sent, the inbox still fills.
    if (await this.focusedUntil(userId)) {
      if (channels.email) await this.focusStore!.holdMail(userId, n.id);
      return;
    }
    if (channels.email) await this.email(n);
    if (channels.push && this.push) await this.push.deliver(userId, pushPayload(n));
  }

  async focus(owner: UserId): Promise<{ until: Date | null; held: number }> {
    const until = await this.focusedUntil(owner);
    if (!until) await this.release(owner);
    return { until, held: until && this.focusStore ? (await this.focusStore.held(owner)).length : 0 };
  }

  /** `minutes` null ends the block now. */
  async setFocus(owner: UserId, minutes: number | null): Promise<{ until: Date | null; held: number }> {
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 5 || minutes > 480)) throw invalid("minutes", "between 5 and 480 minutes, or null to stop");
    await this.focusStore?.set(owner, minutes === null ? null : new Date(this.clock.now().getTime() + minutes * 60_000));
    return this.focus(owner);
  }

  /** For the scheduler: sends what was held for everybody whose block is over. */
  async releaseHeld(): Promise<void> {
    for (const owner of (await this.focusStore?.ownersWithHeldMail()) ?? []) {
      if (!(await this.focusedUntil(owner))) await this.release(owner);
    }
  }

  private async focusedUntil(owner: UserId): Promise<Date | null> {
    const until = (await this.focusStore?.until(owner)) ?? null;
    return until && until > this.clock.now() ? until : null;
  }

  private async release(owner: UserId): Promise<void> {
    for (const n of (await this.focusStore?.held(owner)) ?? []) {
      if (await this.focusStore!.takeHeld(n.id)) await this.email(n);
    }
  }

  async list(owner: UserId, opts: { unreadOnly?: boolean; limit?: number } = {}) {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    return { items: await this.notifications.list(owner, { unreadOnly: !!opts.unreadOnly, limit }), unread: await this.notifications.unreadCount(owner) };
  }

  /** `ids` undefined marks everything read. Returns the unread count afterwards. */
  async markRead(owner: UserId, ids?: string[]): Promise<number> {
    if (ids && ids.length > 200) throw invalid("ids", "at most 200 at a time");
    await this.notifications.markRead(owner, ids as NotificationId[] | undefined, this.clock.now());
    return this.notifications.unreadCount(owner);
  }

  async preferences(owner: UserId): Promise<PreferenceRow[]> {
    const stored = await this.prefs.list(owner);
    const value = (category: NotificationCategory, channel: NotificationChannel) => stored.find((s) => s.category === category && s.channel === channel)?.enabled ?? DEFAULT_CHANNELS[channel];
    return NOTIFICATION_CATEGORIES.map((category) => ({ category, app: value(category, "app"), email: value(category, "email"), push: value(category, "push") }));
  }

  async setPreference(owner: UserId, category: string, channel: string, enabled: unknown): Promise<PreferenceRow[]> {
    if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(category)) throw invalid("category", "unknown category");
    if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(channel)) throw invalid("channel", "unknown channel");
    if (typeof enabled !== "boolean") throw invalid("enabled", "must be true or false");
    await this.prefs.set(owner, category as NotificationCategory, channel as NotificationChannel, enabled);
    return this.preferences(owner);
  }

  deliveries(owner: UserId, limit = 20): Promise<(EmailDelivery & { title: string })[]> {
    return this.notifications.listDeliveries(owner, Math.min(Math.max(limit, 1), 100));
  }

  /** Sends a message to the person's own address. `sent` is false when the mail driver only logs. */
  async sendTest(owner: UserId): Promise<{ sent: boolean }> {
    const user = await this.users.findById(owner);
    if (!user) throw notFound("user");
    const language = await languageOf(this.settings, owner);
    const t = texts(language).test();
    try {
      await this.mailer.send(renderNotificationMail(user.email, user.name, { ...t, link: null }, language, this.settings.settingsUrl));
    } catch (err) {
      throw upstream(safeMailError(err));
    }
    return { sent: this.settings.mailSends };
  }

  private async channelsFor(userId: UserId, category: NotificationCategory) {
    const row = (await this.preferences(userId)).find((p) => p.category === category)!;
    return { app: row.app, email: row.email, push: row.push && this.push !== null };
  }

  private async email(n: Notification): Promise<void> {
    const delivery = (status: EmailDelivery["status"], error: string | null) =>
      this.notifications.recordDelivery({ id: ulid(), notificationId: n.id, userId: n.userId, status, error, createdAt: this.clock.now() });
    const user = await this.users.findById(n.userId);
    if (!user) return void (await delivery("skipped", "the person no longer exists"));
    try {
      await this.mailer.send(renderNotificationMail(user.email, user.name, n, await languageOf(this.settings, n.userId), this.settings.settingsUrl));
      await delivery(this.settings.mailSends ? "sent" : "skipped", this.settings.mailSends ? null : "MAIL_DRIVER=log: not sent");
    } catch (err) {
      await delivery("failed", safeMailError(err));
    }
  }
}

/** Mailers throw errors with safe messages; anything else becomes a generic one. */
export function safeMailError(err: unknown): string {
  const m = err instanceof Error ? err.message : "";
  return m.startsWith("mail:") ? m.slice(5).trim().slice(0, 200) : "the mail could not be sent";
}
