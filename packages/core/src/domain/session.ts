// SPDX-License-Identifier: AGPL-3.0-only
import type { Brand, UserId } from "./ids";

export type SessionId = Brand<string, "SessionId">;

/** Server-side session. Only a SHA-256 hash of the token is stored. */
export interface Session {
  id: SessionId;
  userId: UserId;
  tokenHash: string;
  userAgent: string | null;
  expiresAt: Date;
  /** When the person last proved who they are in this session (sign-in, or the password again). */
  confirmedAt?: Date | null;
  createdAt: Date;
}
