// SPDX-License-Identifier: AGPL-3.0-only
import type { NoteId, ProjectId, UserId } from "./ids";

/** A Markdown note, optionally attached to a project. Deleting the project keeps the note. */
export interface Note {
  id: NoteId;
  ownerId: UserId;
  projectId: ProjectId | null;
  title: string;
  /** Markdown source. */
  body: string;
  /** Lower-case tags found as #tag in the body. Derived, never set directly. */
  tags: string[];
  /** "YYYY-MM-DD" when this is the daily note of that day, else null. */
  dailyDate: string | null;
  createdAt: Date;
  updatedAt: Date;
}
