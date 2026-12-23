// SPDX-License-Identifier: AGPL-3.0-only
import { ArgumentsHost, Catch, HttpException, HttpStatus, type ExceptionFilter } from "@nestjs/common";
import { DomainError } from "@quarterstack/core";
import type { Response } from "express";

const STATUS: Record<DomainError["type"], number> = { not_found: 404, validation: 422, conflict: 409, forbidden: 403, upstream: 502 };

/** Every error leaves the API as RFC 9457 application/problem+json. */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  constructor(private readonly onUnexpected: (err: unknown) => void) {}

  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let title = "Internal Server Error";
    let detail: string | undefined;
    let errors: { field: string; message: string }[] | undefined;

    if (err instanceof DomainError) {
      status = STATUS[err.type];
      title = err.type.replace("_", " ");
      detail = err.message;
      errors = err.details.length ? err.details : undefined;
    } else if (err instanceof HttpException) {
      status = err.getStatus();
      const body = err.getResponse();
      title = typeof body === "string" ? body : ((body as { error?: string }).error ?? err.message);
      detail = typeof body === "object" ? String((body as { message?: unknown }).message ?? "") || undefined : undefined;
    } else {
      this.onUnexpected(err);
    }

    res
      .status(status)
      .type("application/problem+json")
      .json({ type: "about:blank", title, status, ...(detail && { detail }), ...(errors && { errors }) });
  }
}
