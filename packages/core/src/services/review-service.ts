// SPDX-License-Identifier: AGPL-3.0-only
import { languageOf, type LanguageSettings } from "./language-of";
import type { PullRequest } from "../domain/github";
import { ulid, type ReviewRuleId, type ReviewRunId, type SkillId, type TrackedRepoId, type UserId } from "../domain/ids";
import type { Notifier } from "../domain/notification";
import type { ReviewRule, ReviewRun, ReviewRunStatus } from "../domain/review";
import { DomainError, invalid, notFound, upstream } from "../errors";
import { GitHubRepoGone, GitHubTokenRejected } from "../ports/github";
import type { Clock, Crypto } from "../ports/infrastructure";
import { GitHubReviewRefused, GitHubReviewRejected, ReviewFailure, type ReviewGitHub, type ReviewRunner, type ReviewWorkspace, type ReviewWorkspaces, type RunnerStatus } from "../ports/reviews";
import type { GitHubConnectionRepository, ReleaseActionRepository, ReviewRuleRepository, ReviewRunRepository, TrackedRepoRepository } from "../ports/repositories";
import { buildReviewPayload, commentableLines, globMatch, parseReport, InvalidReport, REVIEW_REPORT_SCHEMA, validPattern } from "../review-report";
import { buildReviewPrompt, buildSystemPrompt, DEFAULT_REVIEW_SKILL, skillBody } from "../review-prompt";
import { GitHubAccess } from "./github-access";
import { Idempotency } from "./idempotency";

export interface ReviewSettings {
  /** Runs at the same time. */
  concurrency: number;
  timeoutMs: number;
  maxTurns: number;
  model: string | null;
  maxDiffBytes: number;
  webUrl: string | null;
  language: "de" | "en";
  languageFor?: LanguageSettings["languageFor"];
}

/** The part of the skill service that reviews need. */
export interface ReviewSkills {
  exists(owner: UserId, id: SkillId): Promise<boolean>;
  bundle(owner: UserId, id: SkillId, version?: number): Promise<{ name: string; version: number; files: { path: string; encoding: "utf8" | "base64"; content: string }[] }>;
}

/** The part of the GitHub data service that reviews need. */
export interface OpenPulls {
  open(owner: UserId): Promise<PullRequest[]>;
}

export type ReviewRunView = Omit<ReviewRun, "commentable">;

export interface ReviewCandidate {
  repositoryId: TrackedRepoId;
  repoFullName: string;
  number: number;
  title: string;
  author: string | null;
  draft: boolean;
  headRef: string;
  baseRef: string;
  headSha: string;
  url: string;
  updatedAt: Date;
  rule: { id: ReviewRuleId; name: string; autoPost: boolean } | null;
  /** The newest run of this pull request (any commit), if there is one. */
  lastRun: ReviewRunView | null;
  /** The last run is of an older commit than the pull request has now. */
  outdated: boolean;
}

export interface RuleInput {
  name: string;
  repoPattern: string;
  basePattern: string;
  skillId: SkillId | null;
  active: boolean;
  autoPost: boolean;
  requestChanges: boolean;
}

export interface StartInput {
  repositoryId: TrackedRepoId;
  number: number;
  ruleId?: ReviewRuleId;
}

export interface RunnerOverview extends RunnerStatus {
  /** Waiting for Claude's usage limit to reset; reviews continue by themselves at this time. */
  pausedUntil: Date | null;
  queued: number;
  running: number;
}

const FAILED_AT_BOOT = "The server stopped while this review was running. Start it again.";
const MIN_PAUSE_MS = 60_000;
const DEFAULT_PAUSE_MS = 30 * 60_000;
const MAX_PAUSE_MS = 6 * 3600_000;
const SKILL_FILES_MAX = 200_000;

const stripCommentable = (r: ReviewRun): ReviewRunView => {
  const { commentable: _unused, ...rest } = r;
  return rest;
};

const toCandidateRule = (r: ReviewRule | null) => (r ? { id: r.id, name: r.name, autoPost: r.autoPost } : null);

/**
 * Claude reviews of pull requests. A review is started by a click (or by a rule that posts automatically once it is done),
 * runs on a prepared read-only copy of the code in a runner, and is posted to GitHub as one review that only comments.
 */
export class ReviewService {
  private readonly access: GitHubAccess;
  private readonly idempotency: Idempotency;
  private queue: { owner: UserId; id: ReviewRunId }[] = [];
  private running = 0;
  private pausedUntil: Date | null = null;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly inflight = new Set<Promise<unknown>>();
  private readonly starting = new Map<string, Promise<unknown>>();

  constructor(
    private readonly rules: ReviewRuleRepository,
    private readonly runs: ReviewRunRepository,
    private readonly connections: GitHubConnectionRepository,
    private readonly repos: TrackedRepoRepository,
    private readonly pulls: OpenPulls,
    private readonly skills: ReviewSkills,
    private readonly github: ReviewGitHub,
    private readonly workspaces: ReviewWorkspaces,
    private readonly runner: ReviewRunner,
    private readonly notifier: Notifier,
    actions: ReleaseActionRepository,
    crypto: Crypto,
    private readonly clock: Clock,
    private readonly settings: ReviewSettings,
  ) {
    this.access = new GitHubAccess(crypto, clock);
    this.idempotency = new Idempotency(actions, clock);
  }

  // ---- rules ----

  listRules(owner: UserId) {
    return this.rules.list(owner);
  }

  async createRule(owner: UserId, input: RuleInput): Promise<ReviewRule> {
    await this.checkRule(owner, input);
    const now = this.clock.now();
    const rule: ReviewRule = { id: ulid(now.getTime()) as ReviewRuleId, ownerId: owner, ...this.clean(input), createdAt: now, updatedAt: now };
    await this.rules.save(rule);
    return rule;
  }

  async updateRule(owner: UserId, id: ReviewRuleId, input: Partial<RuleInput>): Promise<ReviewRule> {
    const rule = await this.rules.find(owner, id);
    if (!rule) throw notFound("review rule");
    const merged: RuleInput = { name: rule.name, repoPattern: rule.repoPattern, basePattern: rule.basePattern, skillId: rule.skillId, active: rule.active, autoPost: rule.autoPost, requestChanges: rule.requestChanges, ...input };
    await this.checkRule(owner, merged);
    const next: ReviewRule = { ...rule, ...this.clean(merged), updatedAt: this.clock.now() };
    await this.rules.save(next);
    return next;
  }

  async removeRule(owner: UserId, id: ReviewRuleId): Promise<void> {
    if (!(await this.rules.find(owner, id))) throw notFound("review rule");
    await this.rules.remove(owner, id);
  }

  private clean(i: RuleInput): RuleInput {
    return { ...i, name: i.name.trim(), repoPattern: i.repoPattern.trim(), basePattern: i.basePattern.trim() };
  }

  private async checkRule(owner: UserId, i: RuleInput) {
    const name = i.name.trim();
    if (name.length < 1 || name.length > 80) throw invalid("name", "the name must be 1 to 80 characters");
    if (!validPattern(i.repoPattern.trim())) throw invalid("repoPattern", "use letters, digits and . _ - / and * as wildcard");
    if (!validPattern(i.basePattern.trim())) throw invalid("basePattern", "use letters, digits and . _ - / and * as wildcard");
    if (i.skillId && !(await this.skills.exists(owner, i.skillId))) throw invalid("skillId", "this skill does not exist");
  }

  /** The first active rule that fits the repository and the branch the pull request merges into. */
  matchRule(rules: ReviewRule[], fullName: string, baseRef: string): ReviewRule | null {
    return rules.find((r) => r.active && globMatch(r.repoPattern, fullName, true) && globMatch(r.basePattern, baseRef)) ?? null;
  }

  // ---- overview ----

  async runnerStatus(): Promise<RunnerOverview> {
    const status = await this.runner.status();
    return { ...status, pausedUntil: this.pausedUntil && this.pausedUntil > this.clock.now() ? this.pausedUntil : null, queued: this.queue.length, running: this.running };
  }

  /** Open pull requests with the rule that fits and the newest review of each. */
  async candidates(owner: UserId): Promise<ReviewCandidate[]> {
    const [pulls, rules, runs] = await Promise.all([this.pulls.open(owner), this.rules.list(owner), this.runs.list(owner, { limit: 200 })]);
    return pulls.map((p) => {
      const last = runs.find((r) => r.repositoryId === p.repositoryId && r.pullNumber === p.number) ?? null;
      return {
        repositoryId: p.repositoryId,
        repoFullName: p.repoFullName,
        number: p.number,
        title: p.title,
        author: p.author,
        draft: p.draft,
        headRef: p.headRef,
        baseRef: p.baseRef,
        headSha: p.headSha,
        url: p.url,
        updatedAt: p.updatedAt,
        rule: toCandidateRule(this.matchRule(rules, p.repoFullName, p.baseRef)),
        lastRun: last ? stripCommentable(last) : null,
        outdated: !!last && last.headSha !== p.headSha,
      };
    });
  }

  async list(owner: UserId, filter: { repositoryId?: TrackedRepoId; pullNumber?: number; limit?: number } = {}): Promise<ReviewRunView[]> {
    return (await this.runs.list(owner, filter)).map(stripCommentable);
  }

  async get(owner: UserId, id: ReviewRunId): Promise<ReviewRunView> {
    const run = await this.runs.find(owner, id);
    if (!run) throw notFound("review");
    return stripCommentable(run);
  }

  // ---- starting ----

  /**
   * Starts a review of the pull request at its current commit. The commit is fixed now, so what is reviewed is what the
   * person saw. A second click for the same commit returns the review that already exists.
   */
  async start(owner: UserId, input: StartInput, key: string | undefined): Promise<{ run: ReviewRunView; reused: boolean; replayed: boolean }> {
    if (this.runner.kind === "off") throw new DomainError("conflict", "the review runner is switched off (REVIEW_RUNNER)");
    const scope = `review:${input.repositoryId}:${input.number}`;
    const lock = `${owner}:${scope}`;
    // One start at a time per pull request, so two clicks cannot create two reviews.
    const before = this.starting.get(lock) ?? Promise.resolve();
    const task = before.catch(() => undefined).then(() => this.idempotency.once(owner, key, scope, () => this.create(owner, input), revive));
    this.starting.set(lock, task);
    try {
      const { value, replayed } = await task;
      return { run: stripCommentable(value.run), reused: value.reused, replayed };
    } finally {
      if (this.starting.get(lock) === task) this.starting.delete(lock);
    }
  }

  private async create(owner: UserId, input: StartInput): Promise<{ run: ReviewRun; reused: boolean }> {
    const repo = await this.repos.findById(owner, input.repositoryId);
    if (!repo) throw notFound("repository");
    if (repo.archived) throw new DomainError("conflict", "the repository is archived");
    const { token } = await this.context(owner, repo.id);
    const pull = await this.call(() => this.github.getPull(token, repo.fullName, input.number));
    if (!pull) throw notFound("pull request");
    if (pull.state !== "open") throw new DomainError("conflict", "the pull request is not open any more");

    const existing = await this.runs.findForCommit(owner, repo.id, pull.number, pull.headSha);
    if (existing) return { run: existing, reused: true };

    const rules = await this.rules.list(owner);
    let rule: ReviewRule | null = null;
    if (input.ruleId) {
      rule = rules.find((r) => r.id === input.ruleId) ?? null;
      if (!rule) throw invalid("ruleId", "this rule does not exist");
    } else rule = this.matchRule(rules, repo.fullName, pull.baseRef);

    let skillName = DEFAULT_REVIEW_SKILL.name;
    let skillVersion: number | null = null;
    if (rule?.skillId) {
      try {
        const b = await this.skills.bundle(owner, rule.skillId);
        skillName = b.name;
        skillVersion = b.version;
      } catch {
        throw new DomainError("conflict", "the skill of this rule does not exist any more");
      }
    }
    const now = this.clock.now();
    const run: ReviewRun = {
      id: ulid(now.getTime()) as ReviewRunId,
      ownerId: owner,
      repositoryId: repo.id,
      repoFullName: repo.fullName,
      pullNumber: pull.number,
      pullTitle: pull.title,
      ruleId: rule?.id ?? null,
      skillId: rule?.skillId ?? null,
      skillName,
      skillVersion,
      headSha: pull.headSha,
      baseRef: pull.baseRef,
      status: "queued",
      step: "queued",
      error: null,
      report: null,
      commentable: {},
      autoPost: rule?.autoPost ?? false,
      requestChanges: rule?.requestChanges ?? false,
      postedEvent: null,
      postedUrl: null,
      postedComments: null,
      postedAt: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
    };
    await this.runs.insert(run);
    this.enqueue(owner, run.id);
    return { run, reused: false };
  }

  // ---- queue ----

  /** Call once when the server starts: runs that were interrupted are marked, runs that were waiting go on. */
  async recover(): Promise<void> {
    await this.runs.failRunning(FAILED_AT_BOOT, this.clock.now());
    for (const run of await this.runs.queued()) this.enqueue(run.ownerId, run.id);
  }

  private enqueue(owner: UserId, id: ReviewRunId, front = false) {
    if (front) this.queue.unshift({ owner, id });
    else this.queue.push({ owner, id });
    this.pump();
  }

  private pump() {
    const now = this.clock.now();
    if (this.pausedUntil && this.pausedUntil > now) {
      if (!this.resumeTimer) {
        this.resumeTimer = setTimeout(() => {
          this.resumeTimer = null;
          this.pausedUntil = null;
          this.pump();
        }, this.pausedUntil.getTime() - now.getTime());
        this.resumeTimer.unref?.();
      }
      return;
    }
    this.pausedUntil = null;
    while (this.running < Math.max(1, this.settings.concurrency) && this.queue.length > 0) {
      const next = this.queue.shift()!;
      this.running++;
      const p = this.execute(next.owner, next.id)
        .catch(() => undefined)
        .finally(() => {
          this.running--;
          this.inflight.delete(p);
          this.pump();
        });
      this.inflight.add(p);
    }
  }

  /** Waits until nothing is running or waiting for a free slot. For tests and for a clean shutdown. */
  async drain(): Promise<void> {
    while (this.inflight.size > 0) await Promise.all([...this.inflight]);
  }

  stop() {
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
  }

  // ---- running ----

  private async step(owner: UserId, id: ReviewRunId, step: string) {
    await this.runs.update(owner, id, ["running"], { step });
  }

  private async execute(owner: UserId, id: ReviewRunId): Promise<void> {
    const run = await this.runs.find(owner, id);
    if (!run || run.status !== "queued") return;
    if (!(await this.runs.update(owner, id, ["queued"], { status: "running", step: "reading", startedAt: this.clock.now(), error: null }))) return;
    let workspace: ReviewWorkspace | null = null;
    try {
      const { token } = await this.context(owner, run.repositoryId);
      const { diff, truncated } = await this.call(() => this.github.getDiff(token, run.repoFullName, run.baseRef, run.headSha, this.settings.maxDiffBytes));
      if (truncated) throw new ReviewFailure(`The pull request is too large to review (more than ${Math.round(this.settings.maxDiffBytes / 1_000_000)} MB of changes).`);
      if (diff.trim() === "") throw new ReviewFailure("The pull request has no changes to review.");
      const skill = await this.loadSkill(owner, run);
      await this.step(owner, id, "fetching");
      const meta = { repository: run.repoFullName, number: run.pullNumber, title: run.pullTitle, base: run.baseRef, head: run.headSha.slice(0, 12), sha: run.headSha };
      workspace = await this.workspaces.create({ token, fullName: run.repoFullName, sha: run.headSha, diff, meta, skillFiles: skill.files });
      await this.step(owner, id, "reviewing");
      const outcome = await this.runner.run({
        runId: run.id,
        workDir: workspace.dir,
        systemPrompt: buildSystemPrompt(skill.name, skill.instructions),
        prompt: buildReviewPrompt(meta),
        schema: REVIEW_REPORT_SCHEMA,
        model: this.settings.model,
        maxTurns: this.settings.maxTurns,
        timeoutMs: this.settings.timeoutMs,
      });
      if (outcome.kind === "rate_limited") return await this.waitForLimit(owner, id, outcome.resetAt);
      if (outcome.kind === "failed") throw new ReviewFailure(outcome.reason);
      let report;
      try {
        report = parseReport(outcome.output);
      } catch (err) {
        if (err instanceof InvalidReport) throw new ReviewFailure(`Claude's answer did not have the expected form (${err.message}). Start the review again.`);
        throw err;
      }
      await this.runs.update(owner, id, ["running"], { status: "done", step: null, report, commentable: commentableLines(diff), finishedAt: this.clock.now() });
      await this.notify(run, report.findings.length, report.findings.filter((f) => f.severity === "blocker").length);
      if (run.autoPost) await this.post(owner, id).catch(() => undefined); // the error is kept on the run
    } catch (err) {
      const reason = err instanceof ReviewFailure || err instanceof DomainError ? err.message : "The review failed unexpectedly. Try again.";
      await this.runs.update(owner, id, ["running"], { status: "failed", step: null, error: reason, finishedAt: this.clock.now() });
    } finally {
      await workspace?.dispose().catch(() => undefined);
    }
  }

  private async loadSkill(owner: UserId, run: ReviewRun): Promise<{ name: string; instructions: string; files: { path: string; content: string }[] }> {
    if (!run.skillId) return { name: DEFAULT_REVIEW_SKILL.name, instructions: DEFAULT_REVIEW_SKILL.instructions, files: [] };
    let bundle;
    try {
      bundle = await this.skills.bundle(owner, run.skillId, run.skillVersion ?? undefined);
    } catch {
      throw new ReviewFailure("The skill of this review does not exist any more.");
    }
    const main = bundle.files.find((f) => f.path === "SKILL.md" && f.encoding === "utf8");
    if (!main) throw new ReviewFailure("The skill of this review has no SKILL.md.");
    let size = 0;
    const files: { path: string; content: string }[] = [];
    for (const f of bundle.files) {
      if (f.encoding !== "utf8" || f.path === "SKILL.md") continue;
      size += f.content.length;
      if (size > SKILL_FILES_MAX) break;
      files.push({ path: f.path, content: f.content });
    }
    return { name: bundle.name, instructions: skillBody(main.content), files };
  }

  private async waitForLimit(owner: UserId, id: ReviewRunId, resetAt: Date | null) {
    const now = this.clock.now();
    const wait = resetAt ? Math.min(Math.max(resetAt.getTime() - now.getTime(), MIN_PAUSE_MS), MAX_PAUSE_MS) : DEFAULT_PAUSE_MS;
    this.pausedUntil = new Date(now.getTime() + wait);
    await this.runs.update(owner, id, ["running"], { status: "queued", step: "waiting_limit", startedAt: null });
    this.enqueue(owner, id, true);
  }

  private async notify(run: ReviewRun, findings: number, blockers: number) {
    const de = (await languageOf(this.settings, run.ownerId)) === "de";
    const what = `${run.repoFullName}#${run.pullNumber}`;
    const title = de ? `Review fertig: ${what}` : `Review finished: ${what}`;
    const body = de ? `${findings} Befunde, davon ${blockers} Blocker.` : `${findings} finding${findings === 1 ? "" : "s"}, ${blockers} blocker${blockers === 1 ? "" : "s"}.`;
    await this.notifier
      .notify(run.ownerId, { category: "review_done", dedupKey: `review:${run.id}`, title, body, link: this.settings.webUrl ? `${this.settings.webUrl.replace(/\/+$/, "")}/reviews` : null })
      .catch(() => undefined);
  }

  // ---- posting ----

  /** Posts the finished review to the pull request: one review, comments only (or "request changes" if the rule says so). */
  async post(owner: UserId, id: ReviewRunId): Promise<ReviewRunView> {
    const run = await this.runs.find(owner, id);
    if (!run) throw notFound("review");
    if (run.status === "posted") return stripCommentable(run);
    if (run.status !== "done" || !run.report) throw new DomainError("conflict", "only a finished review can be posted");
    if (!(await this.runs.update(owner, id, ["done"], { status: "posting", error: null }))) throw new DomainError("conflict", "this review is being posted already");
    try {
      const { token } = await this.context(owner, run.repositoryId);
      const options = { requestChanges: run.requestChanges, sha: run.headSha, skill: run.skillName };
      const send = (commentable: typeof run.commentable) => {
        const payload = buildReviewPayload(run.report!, commentable, options);
        return this.callReview(() => this.github.createReview(token, run.repoFullName, run.pullNumber, { commitId: run.headSha, ...payload })).then((r) => ({ r, payload }));
      };
      let sent;
      try {
        sent = await send(run.commentable);
      } catch (err) {
        if (!(err instanceof GitHubReviewRejected)) throw err;
        sent = await send({}); // GitHub did not accept a line: put every finding into the text instead
      }
      await this.runs.update(owner, id, ["posting"], { status: "posted", postedEvent: sent.payload.event, postedUrl: sent.r.url, postedComments: sent.payload.comments.length, postedAt: this.clock.now() });
    } catch (err) {
      const reason = err instanceof DomainError ? err.message : "The review could not be posted. Try again.";
      await this.runs.update(owner, id, ["posting"], { status: "done", error: `Posting failed: ${reason}` });
      throw err instanceof DomainError ? err : upstream("The review could not be posted");
    }
    return this.get(owner, id);
  }

  // ---- GitHub access ----

  private async context(owner: UserId, repositoryId: TrackedRepoId) {
    const repo = await this.repos.findById(owner, repositoryId);
    if (!repo) throw notFound("repository");
    const connection = await this.connections.findById(owner, repo.connectionId);
    if (!connection) throw notFound("GitHub connection");
    return { repo, token: this.access.token(connection) };
  }

  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof DomainError || err instanceof ReviewFailure) throw err;
      if (err instanceof GitHubRepoGone) throw notFound("repository on GitHub");
      if (err instanceof GitHubTokenRejected) throw new DomainError("conflict", "GitHub rejected the token, connect the account again");
      throw upstream("GitHub could not be reached");
    }
  }

  private async callReview<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof GitHubReviewRejected) throw err;
      if (err instanceof GitHubReviewRefused) throw new DomainError("forbidden", "GitHub refused: the connection has no write access to this repository (it needs the repo scope and a write role)");
      return this.call(() => Promise.reject(err));
    }
  }
}

function revive(v: { run: ReviewRun; reused: boolean }): { run: ReviewRun; reused: boolean } {
  const d = (x: Date | string | null) => (x === null ? null : new Date(x));
  const r = v.run;
  return { reused: v.reused, run: { ...r, createdAt: new Date(r.createdAt), startedAt: d(r.startedAt), finishedAt: d(r.finishedAt), postedAt: d(r.postedAt) } };
}

export type { ReviewRunStatus };
