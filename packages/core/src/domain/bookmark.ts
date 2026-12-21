// SPDX-License-Identifier: AGPL-3.0-only
import type { BookmarkId, UserId } from "./ids";

export interface Bookmark {
  id: BookmarkId;
  ownerId: UserId;
  url: string;
  title: string;
  description: string | null;
  /** When the page's title and description were last read; null if never. */
  fetchedAt: Date | null;
  /** Safe words about why reading the page failed; null when it worked or was not tried. */
  fetchError: string | null;
  createdAt: Date;
  updatedAt: Date;
}
