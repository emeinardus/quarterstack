// SPDX-License-Identifier: AGPL-3.0-only
import { Controller, HttpCode, HttpException, Inject, Post, Req, type RawBodyRequest } from "@nestjs/common";
import { DomainError, type GitHubWebhookService } from "@quarterstack/core";
import type { Request } from "express";
import { ZodError } from "zod";
import { parseWebhook, signatureMatches } from "../github/webhook-payload";
import { Public } from "../http/auth.guard";
import type { AppLogger } from "../logger";
import { GITHUB_WEBHOOK, LOGGER, WEBHOOK_SECRET } from "../tokens";

/** Receives GitHub webhooks. No sign-in: the signature with the shared secret is the proof. */
@Controller("api/v1/webhooks")
export class WebhooksController {
  constructor(
    @Inject(GITHUB_WEBHOOK) private readonly webhooks: GitHubWebhookService,
    @Inject(WEBHOOK_SECRET) private readonly secret: string | null,
    @Inject(LOGGER) private readonly log: AppLogger,
  ) {}

  @Public()
  @Post("github")
  @HttpCode(200)
  async github(@Req() req: RawBodyRequest<Request>) {
    if (!this.secret) throw new DomainError("not_found", "GitHub webhooks are not switched on (set GITHUB_WEBHOOK_SECRET)");
    const raw = req.rawBody;
    if (!raw) throw new DomainError("validation", "send the webhook as application/json");
    if (!signatureMatches(this.secret, raw, req.header("x-hub-signature-256"))) {
      throw new HttpException({ error: "Unauthorized", message: "the webhook signature does not match" }, 401);
    }
    const event = String(req.header("x-github-event") ?? "");
    let parsed;
    try {
      parsed = parseWebhook(event, req.body);
    } catch (err) {
      if (err instanceof ZodError) throw new DomainError("validation", `the ${event} payload is not what GitHub documents`);
      throw err;
    }
    if (parsed.type === "ping") return { event, ok: true };
    if (parsed.type === "ignored") return { event, ignored: true };
    const matched = await this.webhooks.apply(parsed.change);
    this.log.debug({ event, matched, delivery: req.header("x-github-delivery") }, "github webhook applied");
    return { event, matched };
  }
}
