// SPDX-License-Identifier: AGPL-3.0-only
import type { ReviewReport, ReviewRule, ReviewRuleId, ReviewRuleRepository, ReviewRun, ReviewRunFilter, ReviewRunId, ReviewRunPatch, ReviewRunRepository, ReviewRunStatus, SkillId, TrackedRepoId, UserId } from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { ReviewRulesTable, ReviewRunsTable } from "../schema";

const bool = (n: number) => n === 1;

function rule(r: Selectable<ReviewRulesTable>): ReviewRule {
  return {
    id: r.id as ReviewRuleId,
    ownerId: r.owner_id as UserId,
    name: r.name,
    repoPattern: r.repo_pattern,
    basePattern: r.base_pattern,
    skillId: r.skill_id as SkillId | null,
    active: bool(r.active),
    autoPost: bool(r.auto_post),
    requestChanges: bool(r.request_changes),
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
  };
}

export class SqlReviewRuleRepository implements ReviewRuleRepository {
  constructor(private readonly db: Db) {}

  async list(owner: UserId): Promise<ReviewRule[]> {
    const rows = await this.db.kysely.selectFrom("review_rules").selectAll().where("owner_id", "=", owner).orderBy("created_at").orderBy("id").execute();
    return rows.map(rule);
  }

  async find(owner: UserId, id: ReviewRuleId): Promise<ReviewRule | null> {
    const r = await this.db.kysely.selectFrom("review_rules").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return r ? rule(r) : null;
  }

  async save(r: ReviewRule): Promise<void> {
    const values = {
      id: r.id,
      owner_id: r.ownerId,
      name: r.name,
      repo_pattern: r.repoPattern,
      base_pattern: r.basePattern,
      skill_id: r.skillId,
      active: r.active ? 1 : 0,
      auto_post: r.autoPost ? 1 : 0,
      request_changes: r.requestChanges ? 1 : 0,
      created_at: this.db.ts(r.createdAt),
      updated_at: this.db.ts(r.updatedAt),
    };
    await this.db.kysely
      .insertInto("review_rules")
      .values(values)
      .onConflict((oc) => oc.column("id").doUpdateSet({ name: values.name, repo_pattern: values.repo_pattern, base_pattern: values.base_pattern, skill_id: values.skill_id, active: values.active, auto_post: values.auto_post, request_changes: values.request_changes, updated_at: values.updated_at }))
      .execute();
  }

  async remove(owner: UserId, id: ReviewRuleId): Promise<void> {
    await this.db.kysely.deleteFrom("review_rules").where("owner_id", "=", owner).where("id", "=", id).execute();
  }
}

const optDate = (v: Date | string | null) => (v === null ? null : toDate(v));

function run(r: Selectable<ReviewRunsTable>): ReviewRun {
  return {
    id: r.id as ReviewRunId,
    ownerId: r.owner_id as UserId,
    repositoryId: r.repository_id as TrackedRepoId,
    repoFullName: r.repo_full_name,
    pullNumber: r.pull_number,
    pullTitle: r.pull_title,
    ruleId: r.rule_id as ReviewRuleId | null,
    skillId: r.skill_id as SkillId | null,
    skillName: r.skill_name,
    skillVersion: r.skill_version,
    headSha: r.head_sha,
    baseRef: r.base_ref,
    status: r.status as ReviewRunStatus,
    step: r.step,
    error: r.error,
    report: r.report_json ? (JSON.parse(r.report_json) as ReviewReport) : null,
    commentable: r.commentable_json ? (JSON.parse(r.commentable_json) as Record<string, [number, number][]>) : {},
    autoPost: bool(r.auto_post),
    requestChanges: bool(r.request_changes),
    postedEvent: r.posted_event as ReviewRun["postedEvent"],
    postedUrl: r.posted_url,
    postedComments: r.posted_comments,
    postedAt: optDate(r.posted_at),
    createdAt: toDate(r.created_at),
    startedAt: optDate(r.started_at),
    finishedAt: optDate(r.finished_at),
  };
}

export class SqlReviewRunRepository implements ReviewRunRepository {
  constructor(private readonly db: Db) {}

  async insert(r: ReviewRun): Promise<void> {
    await this.db.kysely
      .insertInto("review_runs")
      .values({
        id: r.id,
        owner_id: r.ownerId,
        repository_id: r.repositoryId,
        repo_full_name: r.repoFullName,
        pull_number: r.pullNumber,
        pull_title: r.pullTitle,
        rule_id: r.ruleId,
        skill_id: r.skillId,
        skill_name: r.skillName,
        skill_version: r.skillVersion,
        head_sha: r.headSha,
        base_ref: r.baseRef,
        status: r.status,
        step: r.step,
        error: r.error,
        report_json: r.report ? JSON.stringify(r.report) : null,
        commentable_json: JSON.stringify(r.commentable),
        auto_post: r.autoPost ? 1 : 0,
        request_changes: r.requestChanges ? 1 : 0,
        posted_event: r.postedEvent,
        posted_url: r.postedUrl,
        posted_comments: r.postedComments,
        posted_at: r.postedAt ? this.db.ts(r.postedAt) : null,
        created_at: this.db.ts(r.createdAt),
        started_at: r.startedAt ? this.db.ts(r.startedAt) : null,
        finished_at: r.finishedAt ? this.db.ts(r.finishedAt) : null,
      })
      .execute();
  }

  async find(owner: UserId, id: ReviewRunId): Promise<ReviewRun | null> {
    const r = await this.db.kysely.selectFrom("review_runs").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return r ? run(r) : null;
  }

  async list(owner: UserId, f: ReviewRunFilter): Promise<ReviewRun[]> {
    let q = this.db.kysely.selectFrom("review_runs").selectAll().where("owner_id", "=", owner);
    if (f.repositoryId) q = q.where("repository_id", "=", f.repositoryId);
    if (f.pullNumber !== undefined) q = q.where("pull_number", "=", f.pullNumber);
    if (f.status && f.status.length > 0) q = q.where("status", "in", f.status);
    const rows = await q.orderBy("created_at", "desc").orderBy("id", "desc").limit(Math.min(f.limit ?? 50, 200)).execute();
    return rows.map(run);
  }

  async findForCommit(owner: UserId, repositoryId: TrackedRepoId, pullNumber: number, headSha: string): Promise<ReviewRun | null> {
    const r = await this.db.kysely
      .selectFrom("review_runs")
      .selectAll()
      .where("owner_id", "=", owner)
      .where("repository_id", "=", repositoryId)
      .where("pull_number", "=", pullNumber)
      .where("head_sha", "=", headSha)
      .where("status", "!=", "failed")
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .executeTakeFirst();
    return r ? run(r) : null;
  }

  async update(owner: UserId, id: ReviewRunId, from: ReviewRunStatus[], p: ReviewRunPatch): Promise<boolean> {
    const set: Record<string, unknown> = {};
    if (p.status !== undefined) set.status = p.status;
    if (p.step !== undefined) set.step = p.step;
    if (p.error !== undefined) set.error = p.error;
    if (p.report !== undefined) set.report_json = p.report ? JSON.stringify(p.report) : null;
    if (p.commentable !== undefined) set.commentable_json = JSON.stringify(p.commentable);
    if (p.postedEvent !== undefined) set.posted_event = p.postedEvent;
    if (p.postedUrl !== undefined) set.posted_url = p.postedUrl;
    if (p.postedComments !== undefined) set.posted_comments = p.postedComments;
    if (p.postedAt !== undefined) set.posted_at = p.postedAt ? this.db.ts(p.postedAt) : null;
    if (p.startedAt !== undefined) set.started_at = p.startedAt ? this.db.ts(p.startedAt) : null;
    if (p.finishedAt !== undefined) set.finished_at = p.finishedAt ? this.db.ts(p.finishedAt) : null;
    if (p.skillName !== undefined) set.skill_name = p.skillName;
    if (p.skillVersion !== undefined) set.skill_version = p.skillVersion;
    const r = await this.db.kysely.updateTable("review_runs").set(set).where("owner_id", "=", owner).where("id", "=", id).where("status", "in", from).executeTakeFirst();
    return Number(r.numUpdatedRows ?? 0) > 0;
  }

  async queued(): Promise<ReviewRun[]> {
    const rows = await this.db.kysely.selectFrom("review_runs").selectAll().where("status", "=", "queued").orderBy("created_at").orderBy("id").execute();
    return rows.map(run);
  }

  async failRunning(error: string, now: Date): Promise<number> {
    const r = await this.db.kysely.updateTable("review_runs").set({ status: "failed", error, step: null, finished_at: this.db.ts(now) }).where("status", "in", ["running", "posting"]).executeTakeFirst();
    return Number(r.numUpdatedRows ?? 0);
  }
}
