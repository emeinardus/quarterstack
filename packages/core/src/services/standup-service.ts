// SPDX-License-Identifier: AGPL-3.0-only
import type { UserId } from "../domain/ids";
import { invalid } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { DashboardRepository, GitHubConnectionRepository, GitHubDataRepository, ReviewRunRepository } from "../ports/repositories";
import { languageOf, type LanguageSettings } from "./language-of";
import type { Language } from "./mail-templates";

export interface Standup {
  since: Date;
  done: string[];
  inProgress: string[];
  pullRequests: { ref: string; title: string; state: string; url: string }[];
  reviews: { ref: string; title: string; url: string | null }[];
  notes: string[];
  /** Ready to paste, in the person's language. */
  text: string;
}

const HEADINGS: Record<Language, Record<"done" | "inProgress" | "pullRequests" | "reviews" | "notes" | "nothing", string>> = {
  en: { done: "Done", inProgress: "In progress", pullRequests: "Pull requests", reviews: "Reviews posted", notes: "Notes", nothing: "Nothing recorded in this time." },
  de: { done: "Erledigt", inProgress: "In Arbeit", pullRequests: "Pull Requests", reviews: "Gepostete Reviews", notes: "Notizen", nothing: "In diesem Zeitraum ist nichts festgehalten." },
};

/** What happened since a while ago, from the instance's own data. Commits are not stored and therefore not listed. */
export class StandupService {
  constructor(
    private readonly data: DashboardRepository,
    private readonly github: GitHubDataRepository,
    private readonly connections: GitHubConnectionRepository,
    private readonly runs: ReviewRunRepository,
    private readonly clock: Clock,
    private readonly settings: LanguageSettings,
  ) {}

  async since(owner: UserId, value = "24h"): Promise<Standup> {
    const m = /^(\d{1,3})h$/.exec(value);
    const hours = m ? Number(m[1]) : 0;
    if (hours < 1 || hours > 168) throw invalid("since", "a number of hours from 1h to 168h");
    const since = new Date(this.clock.now().getTime() - hours * 3600_000);
    const [tasks, pulls, connections, runs, notes, language] = await Promise.all([
      this.data.recentTasks(owner, 200),
      this.github.listPullRequests(owner, {}, 200),
      this.connections.list(owner),
      this.runs.list(owner, { status: ["posted"], limit: 100 }),
      this.data.recentNotes(owner, 100),
      languageOf(this.settings, owner),
    ]);
    const logins = new Set(connections.map((c) => c.login.toLowerCase()));
    const recent = tasks.filter((t) => t.updatedAt >= since);
    const result = {
      since,
      done: recent.filter((t) => t.status === "done").map((t) => t.title),
      inProgress: recent.filter((t) => t.status === "in_progress").map((t) => t.title),
      pullRequests: pulls
        .filter((p) => p.updatedAt >= since && p.author && logins.has(p.author.toLowerCase()))
        .map((p) => ({ ref: `${p.repoFullName}#${p.number}`, title: p.title, state: p.state, url: p.url })),
      reviews: runs.filter((r) => r.postedAt && r.postedAt >= since).map((r) => ({ ref: `${r.repoFullName}#${r.pullNumber}`, title: r.pullTitle, url: r.postedUrl })),
      notes: notes.filter((n) => n.updatedAt >= since).map((n) => n.title),
    };
    const h = HEADINGS[language];
    const sections: [string, string[]][] = [
      [h.done, result.done],
      [h.inProgress, result.inProgress],
      [h.pullRequests, result.pullRequests.map((p) => `${p.ref} ${p.title} (${p.state})`)],
      [h.reviews, result.reviews.map((r) => `${r.ref} ${r.title}`)],
      [h.notes, result.notes],
    ];
    const text = sections.filter(([, lines]) => lines.length).map(([title, lines]) => `${title}:\n${lines.map((l) => `- ${l}`).join("\n")}`).join("\n\n");
    return { ...result, text: text || h.nothing };
  }
}
