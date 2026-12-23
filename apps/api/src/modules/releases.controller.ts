// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Query, Req, Res } from "@nestjs/common";
import { DomainError, type ReleaseService, type TrackedRepoId } from "@quarterstack/core";
import type { Response } from "express";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { RELEASES } from "../tokens";

const Notes = z.object({ tagName: z.string().max(100), targetCommitish: z.string().max(200).optional(), previousTagName: z.string().max(100).optional() });
const Create = z.object({
  tagName: z.string().max(100),
  targetCommitish: z.string().max(200).optional(),
  name: z.string().max(300).optional(),
  body: z.string().max(200_000).optional(),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
  makeLatest: z.boolean().optional(),
});
const Publish = z.object({ makeLatest: z.boolean().optional() });

/** Releases of tracked repositories: overview, notes, creating a draft or a published release, publishing a draft. */
@Controller("api/v1/releases")
export class ReleasesController {
  constructor(@Inject(RELEASES) private readonly releases: ReleaseService) {}

  @Get("overview")
  overview(@Req() req: AuthedRequest, @Query("connection") connection?: string, @Query("org") org?: string, @Query("pending") pending?: string) {
    return this.releases.overview(currentUser(req).id, { connectionId: connection || undefined, ownerLogin: org || undefined, pendingOnly: pending === "true" });
  }

  @Get("repos/:id")
  status(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.releases.status(currentUser(req).id, id as TrackedRepoId);
  }

  @Post("repos/:id/notes")
  @HttpCode(200)
  notes(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.releases.notes(currentUser(req).id, id as TrackedRepoId, parse(Notes, body));
  }

  /** Publishing needs an Idempotency-Key, so a double click or a retry cannot create two releases. */
  @Post("repos/:id")
  async create(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown, @Headers("idempotency-key") key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const input = parse(Create, body);
    if (input.draft === false && !key) throw new DomainError("validation", "publishing needs an Idempotency-Key header", [{ field: "Idempotency-Key", message: "required" }]);
    const result = await this.releases.create(currentUser(req).id, id as TrackedRepoId, input, key);
    res.status(result.replayed ? 200 : 201);
    if (result.replayed) res.setHeader("Idempotent-Replayed", "true");
    return result.release;
  }

  @Post("repos/:id/releases/:releaseId/publish")
  async publish(
    @Req() req: AuthedRequest,
    @Param("id") id: string,
    @Param("releaseId") releaseId: string,
    @Body() body: unknown,
    @Headers("idempotency-key") key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!key) throw new DomainError("validation", "publishing needs an Idempotency-Key header", [{ field: "Idempotency-Key", message: "required" }]);
    const result = await this.releases.publish(currentUser(req).id, id as TrackedRepoId, releaseId, parse(Publish, body ?? {}), key);
    res.status(200);
    if (result.replayed) res.setHeader("Idempotent-Replayed", "true");
    return result.release;
  }
}
