// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto";
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import { DomainError, type AreaId, type ProjectService, type GitHubConnectionId, type GitHubDataService, type GitHubService, type IssueState, type ProjectId, type PullRequestState, type TrackedRepoId } from "@quarterstack/core";
import type { Response } from "express";
import { z } from "zod";
import { FLOW_COOKIE, sealFlow } from "../auth/flow-cookie";
import type { GitHubConnectFlow } from "../github/connect-flow";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import type { CookiePolicy } from "../http/cookies";
import { parse } from "../http/validate";
import { COOKIE_POLICY, GITHUB, GITHUB_CONNECT, GITHUB_DATA, GITHUB_SETTINGS, PROJECTS, SIGNIN_SETTINGS } from "../tokens";
import { safeRedirect, type SigninSettings } from "./external-auth.controller";

export interface GitHubSettings {
  /** True when GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET are set. Without them nothing can be connected. */
  configured: boolean;
  mode: "app" | "oauth";
  scopes: string;
  /** GitHub App with a known short name: where to install it on accounts and repositories. */
  installUrl: string | null;
  /** What to enter when the app is registered on GitHub, so the web app can guide an admin through it. */
  setup: { registerUrl: string; homepageUrl: string; callbackUrl: string };
  /** Where GitHub should send webhooks, and whether GITHUB_WEBHOOK_SECRET is set so they are accepted. */
  webhook: { enabled: boolean; url: string };
}

const only = <T extends string>(csv: string | undefined, allowed: readonly T[]): T[] | undefined =>
  csv ? csv.split(",").filter((s): s is T => (allowed as readonly string[]).includes(s)) : undefined;
const PR_STATES = ["open", "closed", "merged"] as const satisfies readonly PullRequestState[];
const ISSUE_STATES = ["open", "closed"] as const satisfies readonly IssueState[];

const SelectBody = z.object({ connectionId: z.string().min(1), fullNames: z.array(z.string().max(200)).max(50) });
const ProjectsBody = z.object({ repositoryIds: z.array(z.string().max(64)).max(50), areaId: z.string().min(1).nullable().optional() });
const LinkBody = z.object({ projectId: z.string().min(1).nullable() });

/** Connect GitHub accounts and choose repositories. The token never appears in any answer. */
@Controller("api/v1/github")
export class GitHubController {
  constructor(
    @Inject(GITHUB) private readonly github: GitHubService,
    @Inject(GITHUB_DATA) private readonly data: GitHubDataService,
    @Inject(GITHUB_CONNECT) private readonly connect: GitHubConnectFlow | null,
    @Inject(GITHUB_SETTINGS) private readonly settings: GitHubSettings,
    @Inject(SIGNIN_SETTINGS) private readonly signin: SigninSettings,
    @Inject(COOKIE_POLICY) private readonly cookies: CookiePolicy,
    @Inject(PROJECTS) private readonly projects: ProjectService,
  ) {}

  @Get()
  async status(@Req() req: AuthedRequest) {
    return { ...this.settings, connections: await this.github.listConnections(currentUser(req).id) };
  }

  /** Browser navigation: sends the person to GitHub and back to the web app (?github=connected or ?github_error=…). */
  @Get("connect")
  start(@Req() req: AuthedRequest, @Query("redirect") redirect: string | undefined, @Res() res: Response) {
    if (!this.connect) throw new DomainError("conflict", "GitHub is not set up on this instance (GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET)");
    const returnTo = safeRedirect(this.signin, redirect ?? `${this.signin.webUrl.replace(/\/+$/, "")}/github`);
    const { flow, url } = this.connect.start(currentUser(req).id as never, returnTo);
    res.cookie(FLOW_COOKIE, sealFlow(flow, this.signin.secret), { httpOnly: true, secure: this.cookies.secure, sameSite: "lax", path: "/api/v1/auth", maxAge: 10 * 60_000 });
    return res.redirect(302, url);
  }

  @Delete("connections/:id")
  @HttpCode(204)
  async disconnect(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.github.disconnect(currentUser(req).id, id as GitHubConnectionId);
  }

  @Get("connections/:id/available")
  available(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.github.available(currentUser(req).id, id as GitHubConnectionId);
  }

  @Get("repositories")
  async repositories(@Req() req: AuthedRequest, @Query("project") project?: string, @Query("connection") connection?: string) {
    const items = await this.github.listRepositories(currentUser(req).id, { projectId: project as ProjectId | undefined, connectionId: connection as GitHubConnectionId | undefined });
    return { items };
  }

  @Post("repositories")
  async select(@Req() req: AuthedRequest, @Body() body: unknown) {
    const input = parse(SelectBody, body);
    return { items: await this.github.select(currentUser(req).id, input.connectionId as GitHubConnectionId, input.fullNames) };
  }

  @Patch("repositories/:id")
  link(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    const input = parse(LinkBody, body);
    return this.github.link(currentUser(req).id, id as TrackedRepoId, input.projectId as ProjectId | null);
  }

  /** Makes a project out of each of these repositories and assigns it. */
  @Post("projects")
  async makeProjects(@Req() req: AuthedRequest, @Body() body: unknown) {
    const input = parse(ProjectsBody, body);
    return { items: await this.github.makeProjects(currentUser(req).id, input.repositoryIds as TrackedRepoId[], (input.areaId ?? null) as AreaId | null, this.projects) };
  }

  @Delete("repositories/:id")
  @HttpCode(204)
  async unselect(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.github.unselect(currentUser(req).id, id as TrackedRepoId);
  }

  /** Fetches what changed on GitHub since the last time. One repository per request, so it stays short. */
  @Post("repositories/:id/sync")
  sync(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.data.sync(currentUser(req).id, id as TrackedRepoId);
  }

  @Get("pull-requests")
  async pullRequests(@Req() req: AuthedRequest, @Query("repo") repo?: string, @Query("project") project?: string, @Query("state") state?: string, @Query("limit") limit?: string) {
    const items = await this.data.pullRequests(currentUser(req).id, { repositoryId: repo as TrackedRepoId | undefined, projectId: project as ProjectId | undefined, state: only<PullRequestState>(state, PR_STATES) }, Number(limit ?? 100));
    return { items };
  }

  @Get("issues")
  async issues(@Req() req: AuthedRequest, @Query("repo") repo?: string, @Query("project") project?: string, @Query("state") state?: string, @Query("limit") limit?: string) {
    const items = await this.data.issues(currentUser(req).id, { repositoryId: repo as TrackedRepoId | undefined, projectId: project as ProjectId | undefined, state: only<IssueState>(state, ISSUE_STATES) }, Number(limit ?? 100));
    return { items };
  }

  /** Makes a task in the repository's project; asking again returns the same task (200 instead of 201). */
  @Post("issues/:id/task")
  async issueToTask(@Req() req: AuthedRequest, @Param("id") id: string, @Res({ passthrough: true }) res: Response) {
    const r = await this.data.issueToTask(currentUser(req).id, id);
    res.status(r.created ? 201 : 200);
    return r;
  }
}
