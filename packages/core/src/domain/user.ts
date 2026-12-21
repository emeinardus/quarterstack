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
  /** Interface and mail language; null or absent: the browser and NOTIFICATION_LANGUAGE decide. */
  language?: "en" | "de" | null;
  createdAt: Date;
  updatedAt: Date;
}
