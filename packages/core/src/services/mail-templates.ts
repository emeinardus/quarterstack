// SPDX-License-Identifier: AGPL-3.0-only
import type { MailMessage } from "../ports/infrastructure";

export type Language = "de" | "en";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const WORDS = {
  de: { open: "Öffnen", footer: "Du bekommst diese Nachricht von deiner Quarterstack-Instanz. Einstellungen: Mehr → Benachrichtigungen.", greeting: "Hallo" },
  en: { open: "Open", footer: "You get this message from your Quarterstack instance. Settings: More → Notifications.", greeting: "Hello" },
} as const;

/** Plain text first, HTML as a plain wrapper of the same words. Nothing from the notification is trusted as markup. */
export function renderNotificationMail(
  to: string,
  name: string,
  n: { title: string; body: string; link: string | null },
  language: Language,
  settingsUrl: string | null,
): MailMessage {
  const w = WORDS[language];
  const link = n.link && /^https?:\/\//i.test(n.link) ? n.link : null;
  const text = [`${w.greeting} ${name},`, "", n.title, n.body, ...(link ? ["", `${w.open}: ${link}`] : []), "", "--", w.footer, ...(settingsUrl ? [settingsUrl] : [])].join("\n");
  const html =
    `<p>${escape(w.greeting)} ${escape(name)},</p>` +
    `<p><strong>${escape(n.title)}</strong><br>${escape(n.body).replace(/\r?\n/g, "<br>")}</p>` +
    (link ? `<p><a href="${escape(link)}">${escape(w.open)}</a></p>` : "") +
    `<p style="color:#666;font-size:12px">${escape(w.footer)}</p>`;
  return { to, subject: n.title.replace(/[\r\n]+/g, " ").slice(0, 200), text, html };
}

/** Texts of the notifications Quarterstack creates itself, in the instance's language. */
export function texts(language: Language) {
  const de = language === "de";
  return {
    pullRequestOpened: (repo: string, number: number, title: string, author: string | null) => ({
      title: de ? `Neuer Pull Request in ${repo}` : `New pull request in ${repo}`,
      body: de ? `#${number} ${title}${author ? ` von ${author}` : ""}` : `#${number} ${title}${author ? ` by ${author}` : ""}`,
    }),
    assigned: (kind: "pull request" | "issue", repo: string, number: number, title: string) => ({
      title: de ? `${kind === "issue" ? "Issue" : "Pull Request"} dir zugewiesen in ${repo}` : `${kind === "issue" ? "Issue" : "Pull request"} assigned to you in ${repo}`,
      body: `#${number} ${title}`,
    }),
    repositoryDeleted: (repo: string) => ({
      title: de ? `Repository ${repo} wurde gelöscht` : `Repository ${repo} was deleted`,
      body: de ? "Bei GitHub gibt es dieses Repository nicht mehr. Entferne es in Quarterstack, wenn du es nicht mehr brauchst." : "It no longer exists on GitHub. Remove it in Quarterstack when you no longer need it.",
    }),
    test: () => ({
      title: de ? "Testnachricht von Quarterstack" : "Test message from Quarterstack",
      body: de ? "Wenn du das liest, funktioniert der E-Mail-Versand." : "If you read this, sending e-mail works.",
    }),
  };
}

export interface DigestContent {
  /** ISO date in the person's time zone. */
  date: string;
  overdue: { title: string; dueDate: string }[];
  overdueTotal: number;
  dueToday: { title: string }[];
  dueTodayTotal: number;
  assigned: { repo: string; number: number; title: string; kind: "pull request" | "issue" }[];
  assignedTotal: number;
  openPullRequests: { repo: string; number: number; title: string; author: string | null }[];
  openPullRequestsTotal: number;
  mergedYesterday: number;
}

/** The digest as title and plain text. Sections without entries are left out; null when there is nothing to say. */
export function renderDigest(c: DigestContent, language: Language): { title: string; body: string } | null {
  const de = language === "de";
  const more = (shown: number, total: number) => (total > shown ? [de ? `… und ${total - shown} weitere` : `… and ${total - shown} more`] : []);
  const sections: string[][] = [];
  if (c.overdueTotal) sections.push([`${de ? "Überfällig" : "Overdue"} (${c.overdueTotal})`, ...c.overdue.map((t) => `• ${t.title} (${de ? "fällig" : "due"} ${t.dueDate})`), ...more(c.overdue.length, c.overdueTotal)]);
  if (c.dueTodayTotal) sections.push([`${de ? "Heute fällig" : "Due today"} (${c.dueTodayTotal})`, ...c.dueToday.map((t) => `• ${t.title}`), ...more(c.dueToday.length, c.dueTodayTotal)]);
  if (c.assignedTotal) sections.push([`${de ? "Dir zugewiesen" : "Assigned to you"} (${c.assignedTotal})`, ...c.assigned.map((a) => `• ${a.repo} #${a.number} ${a.title}`), ...more(c.assigned.length, c.assignedTotal)]);
  if (c.openPullRequestsTotal) sections.push([`${de ? "Offene Pull Requests anderer" : "Open pull requests by others"} (${c.openPullRequestsTotal})`, ...c.openPullRequests.map((p) => `• ${p.repo} #${p.number} ${p.title}${p.author ? ` (${p.author})` : ""}`), ...more(c.openPullRequests.length, c.openPullRequestsTotal)]);
  if (c.mergedYesterday) sections.push([de ? `Gestern gemergt: ${c.mergedYesterday} Pull Request${c.mergedYesterday === 1 ? "" : "s"}` : `Merged yesterday: ${c.mergedYesterday} pull request${c.mergedYesterday === 1 ? "" : "s"}`]);
  if (sections.length === 0) return null;
  const [y, m, d] = c.date.split("-");
  const title = de ? `Dein Tagesüberblick, ${d}.${m}.${y}` : `Your daily digest, ${c.date}`;
  return { title, body: sections.map((s) => s.join("\n")).join("\n\n") };
}
