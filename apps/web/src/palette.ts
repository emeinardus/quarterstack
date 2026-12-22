// SPDX-License-Identifier: AGPL-3.0-only
import type { SearchHit } from "./api";
import { t } from "./i18n";

export interface Command {
  label: string;
  hint: string;
  href: string;
  /** Put on the clipboard instead of opening a page. */
  copy?: string;
}

const PAGE = t("Page", "Seite");
const ACTION = t("Action", "Aktion");

export const COMMANDS: Command[] = [
  { label: t("Today", "Heute"), hint: PAGE, href: "/" },
  { label: t("Tasks", "Aufgaben"), hint: PAGE, href: "/tasks" },
  { label: t("Projects", "Projekte"), hint: PAGE, href: "/projects" },
  { label: "GitHub", hint: PAGE, href: "/github" },
  { label: "Code", hint: PAGE, href: "/github/activity" },
  { label: t("Knowledge", "Wissen"), hint: PAGE, href: "/knowledge" },
  { label: "Skills", hint: PAGE, href: "/skills" },
  { label: "Snippets", hint: PAGE, href: "/snippets" },
  { label: "Standup", hint: PAGE, href: "/standup" },
  { label: "Reviews", hint: PAGE, href: "/reviews" },
  { label: "Releases", hint: PAGE, href: "/releases" },
  { label: t("Cloud usage", "Cloud-Verbrauch"), hint: PAGE, href: "/cloud" },
  { label: t("Notifications", "Benachrichtigungen"), hint: PAGE, href: "/notifications" },
  { label: t("Access tokens", "Zugriffstoken"), hint: PAGE, href: "/tokens" },
  { label: t("Settings", "Einstellungen"), hint: PAGE, href: "/settings" },
  { label: t("Account", "Konto"), hint: PAGE, href: "/account" },
  { label: t("Capture a thought or task", "Gedanken oder Aufgabe erfassen"), hint: ACTION, href: "/capture" },
  { label: t("Start a review", "Review starten"), hint: ACTION, href: "/reviews" },
  { label: t("Create a release", "Release erstellen"), hint: ACTION, href: "/releases" },
  { label: t("Connect GitHub", "GitHub verbinden"), hint: ACTION, href: "/github" },
];

/** Every typed word has to appear somewhere in the label. */
export function matchCommands(query: string, commands: Command[] = COMMANDS): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return commands.filter((c) => words.every((w) => c.label.toLowerCase().includes(w)));
}

export function hitHref(h: Pick<SearchHit, "kind" | "id">): string {
  if (h.kind === "note") return `/knowledge?note=${h.id}`;
  if (h.kind === "skill") return `/skills?skill=${h.id}`;
  if (h.kind === "project") return `/projects?project=${h.id}`;
  if (h.kind === "task") return `/tasks?task=${h.id}`;
  return `/knowledge?tab=${h.kind === "inbox" ? "inbox" : "bookmarks"}&item=${h.id}`;
}
