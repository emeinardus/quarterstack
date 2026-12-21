// SPDX-License-Identifier: AGPL-3.0-only
import type { InboxItemId, UserId } from "./ids";

export const INBOX_KINDS = ["thought", "link", "snippet"] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

/** What became of an inbox entry. */
export type InboxOutcome = "note" | "task" | "bookmark" | "archived";

/** A quick capture waiting to be sorted. */
export interface InboxItem {
  id: InboxItemId;
  ownerId: UserId;
  kind: InboxKind;
  text: string;
  /** Set for links. */
  url: string | null;
  createdAt: Date;
  handledAt: Date | null;
  handledAs: InboxOutcome | null;
  /** The note, task or bookmark made from it. */
  targetId: string | null;
}
