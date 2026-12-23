// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Inject, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import { DomainError, reportMarkdown, type ReviewRuleId, type ReviewRunId, type ReviewService, type SkillId, type TrackedRepoId } from "@quarterstack/core";
import type { Response } from "express";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { REVIEWS } from "../tokens";

const RuleBody = z.object({
  name: z.string().min(1).max(80),
  repoPattern: z.string().min(1).max(200),
  basePattern: z.string().min(1).max(200),
  skillId: z.string().min(1).max(40).nullable(),
  active: z.boolean(),
  autoPost: z.boolean(),
  requestChanges: z.boolean(),
});
const RulePatch = RuleBody.partial();
const Start = z.object({ repositoryId: z.string().min(1).max(40), number: z.number().int().min(1).max(10_000_000), ruleId: z.string().min(1).max(40).optional() });

/**
 * A review uses the operator's own Claude token, on the operator's server, with instructions the person writes. That is
 * for the people who run the instance.
 */
const mayStart = (req: AuthedRequest) => currentUser(req).role === "admin";

/** Claude reviews: rules, open pull requests, starting a review, reading it and posting it to GitHub. */
@Controller("api/v1/reviews")
export class ReviewsController {
  constructor(@Inject(REVIEWS) private readonly reviews: ReviewService) {}

  @Get("runner")
  async runner(@Req() req: AuthedRequest) {
    return { ...(await this.reviews.runnerStatus()), mayStart: mayStart(req) };
  }

  @Get("rules")
  async rules(@Req() req: AuthedRequest) {
    return { items: await this.reviews.listRules(currentUser(req).id) };
  }

  @Post("rules")
  async createRule(@Req() req: AuthedRequest, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const input = parse(RuleBody, body);
    res.status(201);
    return this.reviews.createRule(currentUser(req).id, { ...input, skillId: input.skillId as SkillId | null });
  }

  @Patch("rules/:id")
  updateRule(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    const input = parse(RulePatch, body);
    return this.reviews.updateRule(currentUser(req).id, id as ReviewRuleId, { ...input, skillId: input.skillId as SkillId | null | undefined } as never);
  }

  @Delete("rules/:id")
  @HttpCode(204)
  async removeRule(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.reviews.removeRule(currentUser(req).id, id as ReviewRuleId);
  }

  @Get("candidates")
  async candidates(@Req() req: AuthedRequest) {
    return { items: await this.reviews.candidates(currentUser(req).id) };
  }

  @Get("runs")
  async runs(@Req() req: AuthedRequest, @Query("repository") repository?: string, @Query("number") number?: string, @Query("limit") limit?: string) {
    const n = number ? Number(number) : undefined;
    const l = limit ? Number(limit) : undefined;
    return { items: await this.reviews.list(currentUser(req).id, { repositoryId: repository as TrackedRepoId | undefined, pullNumber: n && Number.isSafeInteger(n) ? n : undefined, limit: l && Number.isSafeInteger(l) ? l : undefined }) };
  }

  /** Starting needs an Idempotency-Key. 202 for a new review, 200 when it already existed or the request was repeated. */
  @Post("runs")
  async start(@Req() req: AuthedRequest, @Body() body: unknown, @Headers("idempotency-key") key: string | undefined, @Res({ passthrough: true }) res: Response) {
    if (!mayStart(req)) throw new DomainError("forbidden", "only admins can start reviews: they run with the Claude subscription and on the server of whoever runs this instance");
    if (!key) throw new DomainError("validation", "starting a review needs an Idempotency-Key header", [{ field: "Idempotency-Key", message: "required" }]);
    const input = parse(Start, body);
    const r = await this.reviews.start(currentUser(req).id, { repositoryId: input.repositoryId as TrackedRepoId, number: input.number, ruleId: input.ruleId as ReviewRuleId | undefined }, key);
    res.status(r.reused || r.replayed ? 200 : 202);
    if (r.replayed) res.setHeader("Idempotent-Replayed", "true");
    return { run: r.run, reused: r.reused };
  }

  @Get("runs/:id")
  run(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.reviews.get(currentUser(req).id, id as ReviewRunId);
  }

  @Get("runs/:id/markdown")
  @Header("content-type", "text/markdown; charset=utf-8")
  async markdown(@Req() req: AuthedRequest, @Param("id") id: string) {
    const run = await this.reviews.get(currentUser(req).id, id as ReviewRunId);
    if (!run.report) throw new DomainError("conflict", "this review has no report");
    return reportMarkdown(run.report, { repo: run.repoFullName, number: run.pullNumber, sha: run.headSha });
  }

  /** Posts a finished review to the pull request. Repeating it is harmless: a posted review is not posted again. */
  @Post("runs/:id/post")
  @HttpCode(200)
  post(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.reviews.post(currentUser(req).id, id as ReviewRunId);
  }
}
