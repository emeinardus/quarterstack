// SPDX-License-Identifier: AGPL-3.0-only
import type { StandupDay, StandupEntry } from "./api";
import { locale, t } from "./i18n";

const TITLES: [StandupEntry["kind"], string][] = [
  ["commit", "Commits"],
  ["done", t("Done", "Erledigt")],
  ["in_progress", t("In progress", "In Arbeit")],
  ["pull_request", "Pull Requests"],
  ["review", t("Reviews posted", "Gepostete Reviews")],
  ["note", t("Notes", "Notizen")],
];
const STATE = { open: t("opened", "geöffnet"), merged: t("merged", "gemergt"), closed: t("closed", "geschlossen") };

export const NOTHING = t("No entry", "Kein Eintrag");

/** The groups of a day that have something in them, in a fixed order. */
export const groups = (day: StandupDay): { kind: StandupEntry["kind"]; title: string; entries: StandupEntry[] }[] =>
  TITLES.map(([kind, title]) => ({ kind, title, entries: day.entries.filter((e) => e.kind === kind) })).filter((g) => g.entries.length > 0);

export const detail = (e: StandupEntry): string => [e.ref, e.state && STATE[e.state]].filter(Boolean).join(" · ");

/** The date is a calendar day, not a moment: read in UTC so that no time zone moves it. */
export function dayTitle(date: string, today: string): string {
  const long = new Date(`${date}T00:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", ...(date.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) });
  const days = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  return days === 0 ? `${t("Today", "Heute")}, ${long}` : days === 1 ? `${t("Yesterday", "Gestern")}, ${long}` : long;
}

/** Plain text for the team chat. */
export function dayText(day: StandupDay, today: string): string {
  const body = groups(day).map((g) => `${g.title}:\n${g.entries.map((e) => `- ${e.text}${detail(e) ? ` (${detail(e)})` : ""}`).join("\n")}`);
  return `${dayTitle(day.date, today)}\n${body.join("\n") || NOTHING}`;
}
