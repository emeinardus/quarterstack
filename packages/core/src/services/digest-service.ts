// SPDX-License-Identifier: AGPL-3.0-only
import { languageOf, type LanguageSettings } from "./language-of";
import { DEFAULT_DIGEST, type DigestSettings, type Weekday } from "../domain/digest";
import type { UserId } from "../domain/ids";
import type { Notifier } from "../domain/notification";
import { invalid } from "../errors";
import type { Clock, Logger } from "../ports/infrastructure";
import type { DigestRepository, GitHubConnectionRepository, GitHubDataRepository, TaskRepository } from "../ports/repositories";
import { isDue, isTimeZone, localMoment, parseTime } from "./digest-schedule";
import { renderDigest, type DigestContent, type Language } from "./mail-templates";

export interface DigestInput {
  enabled: boolean;
  time: string;
  timezone: string;
  weekdays: number[];
}

export interface DigestRunResult {
  checked: number;
  due: number;
  notified: number;
  /** Due, but there was nothing to report. */
  empty: number;
  failed: number;
}

const SHOWN = 5;

/** Builds the daily digest from what is already in the database and hands it to the notification pipeline. */
export class DigestService {
  constructor(
    private readonly digests: DigestRepository,
    private readonly tasks: TaskRepository,
    private readonly github: GitHubDataRepository,
    private readonly connections: GitHubConnectionRepository,
    private readonly notifier: Notifier,
    private readonly clock: Clock,
    private readonly settings: LanguageSettings & { webUrl: string | null; timezoneFor?: (owner: UserId) => Promise<string | undefined> },
    private readonly log?: Logger,
  ) {}

  async get(owner: UserId): Promise<DigestSettings> {
    const saved = await this.digests.find(owner);
    if (saved) return saved;
    const timezone = await this.settings.timezoneFor?.(owner);
    return { userId: owner, ...DEFAULT_DIGEST, ...(timezone && isTimeZone(timezone) && { timezone }), updatedAt: null };
  }

  async update(owner: UserId, input: DigestInput): Promise<DigestSettings> {
    if (typeof input.enabled !== "boolean") throw invalid("enabled", "must be true or false");
    if (parseTime(input.time) === null) throw invalid("time", "use the form HH:MM, for example 07:30");
    if (typeof input.timezone !== "string" || !isTimeZone(input.timezone)) throw invalid("timezone", "unknown time zone, use a name like Europe/Berlin");
    const days = [...new Set(input.weekdays)];
    if (days.length === 0 || days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw invalid("weekdays", "choose at least one day, numbered 1 (Monday) to 7 (Sunday)");
    const saved: DigestSettings = { userId: owner, enabled: input.enabled, time: input.time, timezone: input.timezone, weekdays: days.sort() as Weekday[], updatedAt: this.clock.now() };
    await this.digests.save(saved);
    return saved;
  }

  /** What the digest would say right now, with the person's time zone. Nothing is sent or recorded. */
  async preview(owner: UserId): Promise<{ title: string; body: string; empty: boolean }> {
    const s = await this.get(owner);
    const built = await this.build(owner, s.timezone);
    return built ? { ...built, empty: false } : { title: "", body: "", empty: true };
  }

  /** Called every minute. Each person gets at most one digest per local day, however often or from wherever this runs. */
  async runDue(at: Date = this.clock.now()): Promise<DigestRunResult> {
    const result: DigestRunResult = { checked: 0, due: 0, notified: 0, empty: 0, failed: 0 };
    for (const s of await this.digests.listEnabled()) {
      result.checked++;
      const { due, moment } = isDue(s, at);
      if (!due) continue;
      result.due++;
      if (!(await this.digests.claim(s.userId, moment.date, at))) {
        result.due--; // somebody else (another instance, an earlier minute) already did this one
        continue;
      }
      try {
        const built = await this.build(s.userId, s.timezone, at);
        if (!built) {
          result.empty++;
          continue;
        }
        await this.notifier.notify(s.userId, { category: "daily_digest", dedupKey: `digest:${moment.date}`, title: built.title, body: built.body, link: this.settings.webUrl });
        result.notified++;
      } catch (err) {
        // The claim is given back so the next minute tries again, until the catch-up window closes.
        await this.digests.release(s.userId, moment.date).catch(() => undefined);
        result.failed++;
        this.log?.warn({ reason: err instanceof Error ? err.name : "error" }, "digest could not be built");
      }
    }
    const threeDaysAgo = new Date(at.getTime() - 3 * 86_400_000);
    await this.digests.prune(localMoment(threeDaysAgo, "UTC").date).catch(() => undefined);
    return result;
  }

  private async build(owner: UserId, timezone: string, at: Date = this.clock.now()): Promise<{ title: string; body: string } | null> {
    const today = localMoment(at, timezone).date;
    const logins = new Set((await this.connections.list(owner)).map((c) => c.login.toLowerCase()));
    const mine = (assignees: string[]) => assignees.some((a) => logins.has(a.toLowerCase()));

    const open = (await this.tasks.list(owner, { status: ["open", "in_progress"], dueBefore: today }, { limit: 200 })).items;
    const overdue = open.filter((t) => t.dueDate && t.dueDate < today).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
    const dueToday = open.filter((t) => t.dueDate === today);

    const prs = await this.github.listPullRequests(owner, { state: ["open"] }, 200);
    const issues = await this.github.listIssues(owner, { state: ["open"] }, 200);
    const assigned = [
      ...prs.filter((p) => mine(p.assignees)).map((p) => ({ repo: p.repoFullName, number: p.number, title: p.title, kind: "pull request" as const })),
      ...issues.filter((i) => mine(i.assignees)).map((i) => ({ repo: i.repoFullName, number: i.number, title: i.title, kind: "issue" as const })),
    ];
    const others = prs.filter((p) => !p.draft && !mine(p.assignees) && !(p.author && logins.has(p.author.toLowerCase())));
    const merged = await this.github.listPullRequests(owner, { state: ["merged"] }, 200);
    const yesterday = localMoment(new Date(at.getTime() - 86_400_000), timezone).date;
    const mergedYesterday = merged.filter((p) => p.mergedAt && localMoment(p.mergedAt, timezone).date === yesterday).length;

    const content: DigestContent = {
      date: today,
      overdue: overdue.slice(0, SHOWN).map((t) => ({ title: t.title, dueDate: t.dueDate! })),
      overdueTotal: overdue.length,
      dueToday: dueToday.slice(0, SHOWN).map((t) => ({ title: t.title })),
      dueTodayTotal: dueToday.length,
      assigned: assigned.slice(0, SHOWN),
      assignedTotal: assigned.length,
      openPullRequests: others.slice(0, SHOWN).map((p) => ({ repo: p.repoFullName, number: p.number, title: p.title, author: p.author })),
      openPullRequestsTotal: others.length,
      mergedYesterday,
    };
    return renderDigest(content, await languageOf(this.settings, owner));
  }
}
