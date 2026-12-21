// SPDX-License-Identifier: AGPL-3.0-only
import type { UserId } from "./ids";

/** 1 = Monday ... 7 = Sunday (ISO). */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface DigestSettings {
  userId: UserId;
  enabled: boolean;
  /** Local time of day, "HH:MM". */
  time: string;
  /** IANA time zone name, e.g. "Europe/Berlin". */
  timezone: string;
  weekdays: Weekday[];
  updatedAt: Date | null;
}

/** What a person has until they change it: off, weekdays at half past seven. */
export const DEFAULT_DIGEST = { enabled: false, time: "07:30", timezone: "UTC", weekdays: [1, 2, 3, 4, 5] as Weekday[] };

/** How long after its time a digest is still sent (a short outage must not lose it, an evening digest is useless). */
export const DIGEST_CATCH_UP_MINUTES = 180;
