// SPDX-License-Identifier: AGPL-3.0-only
import type { UserId } from "../domain/ids";
import { invalid } from "../errors";
import type { GitHubClient } from "../ports/github";
import type { Clock, Crypto, Logger } from "../ports/infrastructure";
import type { DashboardRepository, GitHubConnectionRepository, GitHubDataRepository, ReviewRunRepository, TrackedRepoRepository } from "../ports/repositories";
import { isTimeZone, localMoment } from "./digest-schedule";
import { GitHubAccess } from "./github-access";

export type StandupKind = "commit" | "done" | "in_progress" | "pull_request" | "review" | "note";

export interface StandupEntry {
  kind: StandupKind;
  /** The same thing has the same id, so a day read twice does not list it twice. */
  id: string;
  text: string;
  /** Repository or pull request, such as owner/name#12. */
  ref?: string;
  /** Pull requests: what happened that day. */
  state?: "open" | "merged" | "closed";
  url?: string | null;
}

export interface StandupDay {
  /** YYYY-MM-DD in the person's time zone. */
  date: string;
  entries: StandupEntry[];
  /** False when GitHub could not be asked for everything; such a day is looked up again. */
  complete: boolean;
  savedAt: Date;
}

export interface StandupRepository {
  list(owner: UserId, dates: string[]): Promise<StandupDay[]>;
  save(owner: UserId, day: StandupDay): Promise<void>;
  /** Of everybody: which of these days are saved, and since when. */
  savedAt(dates: string[]): Promise<{ owner: UserId; date: string; savedAt: Date }[]>;
  people(): Promise<{ id: UserId; timezone: string }[]>;
}

const DAY = 86_400_000;
/** Today changes all the time; what is newer than this is shown as it is. */
const FRESH_MS = 5 * 60_000;
/** Commits are often pushed or merged days later, so recent days are looked at again now and then. */
const SETTLED_MS = 7 * DAY;
const RECHECK_MS = 3600_000;
const MAX_DAYS = 31;
/** Per scheduler run, so that a function platform does not cut the run off. */
const PER_RUN = 5;
const AT_ONCE = 6;
const ORDER: StandupKind[] = ["commit", "done", "in_progress", "pull_request", "review", "note"];

const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** What somebody did, day by day. A day is saved, because tasks and notes only know when they were changed last. */
export class StandupHistoryService {
  private readonly access: GitHubAccess;

  constructor(
    private readonly days: StandupRepository,
    private readonly data: DashboardRepository,
    private readonly github: GitHubDataRepository,
    private readonly connections: GitHubConnectionRepository,
    private readonly repos: TrackedRepoRepository,
    private readonly runs: ReviewRunRepository,
    private readonly client: GitHubClient,
    crypto: Crypto,
    private readonly clock: Clock,
    private readonly timezoneFor: (owner: UserId) => Promise<string | undefined>,
    private readonly log?: Logger,
  ) {
    this.access = new GitHubAccess(crypto, clock);
  }

  /** The newest day first. `before` continues further back. */
  async list(owner: UserId, options: { days?: number; before?: string; refresh?: boolean } = {}): Promise<{ today: string; days: StandupDay[] }> {
    const count = options.days ?? 3;
    if (!Number.isInteger(count) || count < 1 || count > MAX_DAYS) throw invalid("days", `a number from 1 to ${MAX_DAYS}`);
    if (options.before !== undefined && !(/^\d{4}-\d{2}-\d{2}$/.test(options.before) && !Number.isNaN(Date.parse(options.before)))) throw invalid("before", "a day like 2026-01-31");
    const zone = await this.zone(owner);
    const today = localMoment(this.clock.now(), zone).date;
    const last = options.before && options.before <= today ? shift(options.before, -1) : today;
    const dates = Array.from({ length: count }, (_, i) => shift(last, -i));
    return { today, days: await this.read(owner, dates, zone, options.refresh ?? false) };
  }

  /** For the scheduler: saves yesterday for everybody for whom it is over and not saved yet. */
  async saveDue(): Promise<{ saved: number }> {
    const now = this.clock.now();
    const people = await this.days.people();
    const due = people.map((p) => {
      const zone = isTimeZone(p.timezone) ? p.timezone : "UTC";
      return { id: p.id, zone, date: shift(localMoment(now, zone).date, -1) };
    });
    const saved = new Map((await this.days.savedAt([...new Set(due.map((d) => d.date))])).map((s) => [`${s.owner} ${s.date}`, s.savedAt]));
    const missing = due.filter((d) => {
      const at = saved.get(`${d.id} ${d.date}`);
      return !at || localMoment(at, d.zone).date <= d.date;
    });
    let count = 0;
    for (const d of missing.slice(0, PER_RUN)) {
      try {
        await this.read(d.id, [d.date], d.zone, false);
        count++;
      } catch (err) {
        this.log?.warn({ reason: err instanceof Error ? err.name : "error" }, "a day could not be saved for the standup");
      }
    }
    return { saved: count };
  }

  private async zone(owner: UserId): Promise<string> {
    const zone = await this.timezoneFor(owner);
    return zone && isTimeZone(zone) ? zone : "UTC";
  }

  private async read(owner: UserId, dates: string[], zone: string, refresh: boolean): Promise<StandupDay[]> {
    const now = this.clock.now();
    const today = localMoment(now, zone).date;
    const stored = new Map((await this.days.list(owner, dates)).map((d) => [d.date, d]));
    const newestRepo = Math.max(0, ...(await this.repos.list(owner)).map((r) => r.createdAt.getTime()));
    const isOver = (d: StandupDay) => localMoment(d.savedAt, zone).date > d.date;
    const wanted = dates.filter((date) => {
      const d = stored.get(date);
      if (!d || newestRepo > d.savedAt.getTime()) return true;
      const age = now.getTime() - d.savedAt.getTime();
      if (date === today) return refresh || !d.complete || age > FRESH_MS;
      const settled = d.savedAt.getTime() - Date.parse(`${date}T00:00:00Z`) > SETTLED_MS;
      return !isOver(d) || !d.complete || (!settled && age > RECHECK_MS);
    });
    if (wanted.length > 0) {
      const { found, complete } = await this.collect(owner, wanted, zone);
      for (const date of wanted) {
        const before = stored.get(date);
        const fresh = found.get(date) ?? [];
        // A day that is over keeps what was seen while it lasted: the task may have been changed again since.
        const kept = (before?.entries ?? []).filter((e) => date !== today || (!complete && e.kind === "commit"));
        const day: StandupDay = { date, entries: merge(kept, fresh), complete, savedAt: now };
        await this.days.save(owner, day);
        stored.set(date, day);
      }
    }
    return dates.map((date) => stored.get(date)!);
  }

  private async collect(owner: UserId, dates: string[], zone: string): Promise<{ found: Map<string, StandupEntry[]>; complete: boolean }> {
    const sorted = [...dates].sort();
    // A day starts up to 14 hours earlier or later than in UTC; what falls outside is dropped below.
    const from = new Date(Date.parse(`${sorted[0]}T00:00:00Z`) - 14 * 3600_000);
    const until = new Date(Date.parse(`${sorted.at(-1)}T00:00:00Z`) + DAY + 14 * 3600_000);
    const wanted = new Set(dates);
    const found = new Map<string, StandupEntry[]>();
    const add = (at: Date | null, entry: StandupEntry) => {
      if (!at || at < from || at > until) return;
      const date = localMoment(at, zone).date;
      if (wanted.has(date)) found.set(date, [...(found.get(date) ?? []), entry]);
    };

    const [tasks, notes, pulls, runs, connections] = await Promise.all([
      this.data.recentTasks(owner, 500),
      this.data.recentNotes(owner, 300),
      this.github.listPullRequests(owner, {}, 500),
      this.runs.list(owner, { status: ["posted"], limit: 200 }),
      this.connections.list(owner),
    ]);
    for (const t of tasks) if (t.status === "done" || t.status === "in_progress") add(t.updatedAt, { kind: t.status, id: t.id, text: t.title });
    for (const n of notes) add(n.updatedAt, { kind: "note", id: n.id, text: n.title });
    const logins = new Set(connections.map((c) => c.login.toLowerCase()));
    for (const p of pulls) {
      if (!p.author || !logins.has(p.author.toLowerCase())) continue;
      const entry = { kind: "pull_request" as const, id: p.id, text: p.title, ref: `${p.repoFullName}#${p.number}`, url: p.url };
      add(p.createdAt, { ...entry, state: "open" });
      if (p.mergedAt) add(p.mergedAt, { ...entry, state: "merged" });
      else if (p.closedAt) add(p.closedAt, { ...entry, state: "closed" });
    }
    for (const r of runs) add(r.postedAt, { kind: "review", id: r.id, text: r.pullTitle, ref: `${r.repoFullName}#${r.pullNumber}`, url: r.postedUrl });

    const { commits, complete } = await this.commits(owner, connections, from, until);
    for (const c of commits) add(c.at, { kind: "commit", id: c.sha, text: c.title, ref: c.repo, url: c.url });
    return { found, complete };
  }

  /** The person's own commits on the default branches of the chosen repositories. */
  private async commits(owner: UserId, connections: Awaited<ReturnType<GitHubConnectionRepository["list"]>>, since: Date, until: Date) {
    const commits: { sha: string; title: string; at: Date; url: string; repo: string }[] = [];
    let complete = true;
    const list = this.client.listCommits?.bind(this.client);
    if (!list) return { commits, complete };
    const queue = (await this.repos.list(owner)).filter((r) => !r.archived && r.accessOk !== false);
    const worker = async () => {
      for (let repo = queue.shift(); repo; repo = queue.shift()) {
        const connection = connections.find((c) => c.id === repo.connectionId);
        if (!connection) continue;
        try {
          const items = await this.access.call(() => list(this.access.token(connection), repo.fullName, { author: connection.login, since, until }));
          commits.push(...items.map((c) => ({ ...c, repo: repo.fullName })));
        } catch {
          complete = false; // the rest is still worth showing; the day is asked for again
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    return { commits, complete };
  }
}

/** Later entries replace earlier ones about the same thing; something finished is no longer in progress. */
function merge(before: StandupEntry[], fresh: StandupEntry[]): StandupEntry[] {
  const all = new Map<string, StandupEntry>();
  // A rebased commit has a new id but is the same work.
  const key = (e: StandupEntry) => (e.kind === "done" || e.kind === "in_progress" ? `task ${e.id}` : e.kind === "commit" ? `commit ${e.ref} ${e.text}` : `${e.kind} ${e.id}`);
  for (const e of [...before, ...fresh]) all.set(key(e), e);
  for (const e of before) if (e.kind === "done") all.set(key(e), e);
  return [...all.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}
