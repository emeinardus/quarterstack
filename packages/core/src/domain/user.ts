// SPDX-License-Identifier: AGPL-3.0-only
import type { UserId } from "./ids";

export type UserRole = "admin" | "member";

export interface User {
  id: UserId;
  email: string;
  name: string;
  role: UserRole;
  passwordHash: string;
  timezone: string;
  /** The person said themselves that this is where they are; until then it is only a guess. */
  timezoneConfirmed?: boolean;
  /** Interface and mail language; null or absent: the browser and NOTIFICATION_LANGUAGE decide. */
  language?: "en" | "de" | null;
  /**
   * When somebody proved that the address is theirs (a verified external sign-in, or a link sent to it). Null or absent:
   * nobody did, so an external sign-in with this address is not joined to the account.
   */
  emailVerifiedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
