// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto";
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import { DomainError, type GitHubConnectionId, type GitHubService, type ProjectId, type TrackedRepoId } from "@quarterdeck/core";
import type { Response } from "express";
import { z } from "zod";
import { FLOW_COOKIE, sealFlow } from "../auth/flow-cookie";
import type { GitHubConnectFlow } from "../github/connect-flow";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import type { CookiePolicy } from "../http/cookies";
import { parse } from "../http/validate";
import { COOKIE_POLICY, GITHUB, GITHUB_CONNECT, GITHUB_SETTINGS, SIGNIN_SETTINGS } from "../tokens";
import { safeRedirect, type SigninSettings } from "./external-auth.controller";

export interface GitHubSettings {
  /** True when GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET are set. Without them nothing can be connected. */
  configured: boolean;
  mode: "app" | "oauth";
  scopes: string;
}

const SelectBody = z.object({ connectionId: z.string().min(1), fullNames: z.array(z.string().max(200)).max(50) });
const LinkBody = z.object({ projectId: z.string().min(1).nullable() });

/** Connect GitHub accounts and choose repositories. The token never appears in any answer. */
@Controller("api/v1/github")
export class GitHubController {
  constructor(
    @Inject(GITHUB) private readonly github: GitHubService,
    @Inject(GITHUB_CONNECT) private readonly connect: GitHubConnectFlow | null,
    @Inject(GITHUB_SETTINGS) private readonly settings: GitHubSettings,
    @Inject(SIGNIN_SETTINGS) private readonly signin: SigninSettings,
    @Inject(COOKIE_POLICY) private readonly cookies: CookiePolicy,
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

  @Delete("repositories/:id")
  @HttpCode(204)
  async unselect(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.github.unselect(currentUser(req).id, id as TrackedRepoId);
  }
}
