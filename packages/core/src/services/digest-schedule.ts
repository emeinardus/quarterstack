// SPDX-License-Identifier: AGPL-3.0-only
import { DIGEST_CATCH_UP_MINUTES, type DigestSettings, type Weekday } from "../domain/digest";

export interface LocalMoment {
  /** "YYYY-MM-DD" in the person's time zone. */
  date: string;
  /** Minutes since local midnight. */
  minutes: number;
  weekday: Weekday;
}

const WEEKDAYS: Record<string, Weekday> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

export function parseTime(time: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** The date, time of day and weekday at `at` in a time zone, daylight saving time included. */
export function localMoment(at: Date, timeZone: string): LocalMoment {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, minutes: Number(get("hour")) * 60 + Number(get("minute")), weekday: WEEKDAYS[get("weekday")]! };
}

/** A digest is due on its weekdays from its time until the catch-up window has passed. */
export function isDue(settings: DigestSettings, at: Date): { due: boolean; moment: LocalMoment } {
  const moment = localMoment(at, settings.timezone);
  const target = parseTime(settings.time);
  const due = settings.enabled && target !== null && settings.weekdays.includes(moment.weekday) && moment.minutes >= target && moment.minutes < target + DIGEST_CATCH_UP_MINUTES;
  return { due, moment };
}
