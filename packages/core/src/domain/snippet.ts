// SPDX-License-Identifier: AGPL-3.0-only
import type { ProjectId, SnippetId, UserId } from "./ids";

/** A command or piece of text to use again. */
export interface Snippet {
  id: SnippetId;
  ownerId: UserId;
  title: string;
  command: string;
  projectId: ProjectId | null;
  createdAt: Date;
  updatedAt: Date;
}
