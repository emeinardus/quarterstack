// SPDX-License-Identifier: AGPL-3.0-only
import type { NotificationId, UserId } from "./ids";

/** What a notification is about. New producers add a category here; people then get a switch for it. */
export const NOTIFICATION_CATEGORIES = ["pull_request_opened", "assigned", "repository_problem", "daily_digest", "usage_warning", "review_done"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

/** Where a notification can go. In-app is the inbox; e-mail needs a configured mail driver; push needs WEB_PUSH and a subscribed device. */
export const NOTIFICATION_CHANNELS = ["app", "email", "push"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/** Used until a person changes it: everything in the inbox, nothing by e-mail or push. (The digest itself only exists once a person switches it on.) */
export const DEFAULT_CHANNELS: Record<NotificationChannel, boolean> = { app: true, email: false, push: false };

export interface Notification {
  id: NotificationId;
  userId: UserId;
  category: NotificationCategory;
  title: string;
  body: string;
  /** Web address or null. */
  link: string | null;
  /** Same key for the same event: a second delivery of it creates nothing. */
  dedupKey: string;
  /** Whether it shows in the inbox (the in-app switch at the time it was created). */
  inApp: boolean;
  createdAt: Date;
  readAt: Date | null;
}

export type DeliveryStatus = "sent" | "failed" | "skipped";

/** One try to send a notification by e-mail. The address and the text are not kept here. */
export interface EmailDelivery {
  id: string;
  notificationId: NotificationId;
  userId: UserId;
  status: DeliveryStatus;
  /** Words that are safe to show; never a secret or the server's raw answer. */
  error: string | null;
  createdAt: Date;
}

export interface NotificationInput {
  category: NotificationCategory;
  dedupKey: string;
  title: string;
  body: string;
  link?: string | null;
}

/** What other services need to say "tell this person". */
export interface Notifier {
  notify(userId: UserId, input: NotificationInput): Promise<void>;
}
