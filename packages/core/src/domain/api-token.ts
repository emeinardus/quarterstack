// SPDX-License-Identifier: AGPL-3.0-only
import type { ApiTokenId, UserId } from "./ids";

/** What a token may reach: only skills (for the command line's skills commands), or everything of the person's data. */
export const API_TOKEN_SCOPES = ["skills", "full"] as const;
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

/** A personal access token. Only a hash of it is stored; the token itself is shown once, when it is made. */
export interface ApiToken {
  id: ApiTokenId;
  ownerId: UserId;
  name: string;
  scope: ApiTokenScope;
  /** The first characters of the token, so that it can be recognized in a list. */
  prefix: string;
  tokenHash: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
}
