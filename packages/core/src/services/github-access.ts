// SPDX-License-Identifier: AGPL-3.0-only
import type { GitHubConnection } from "../domain/github";
import { DomainError, upstream } from "../errors";
import { GitHubTokenRejected } from "../ports/github";
import type { Clock, Crypto } from "../ports/infrastructure";

/** The only place a stored token is decrypted, and the one place errors from GitHub are translated. */
export class GitHubAccess {
  constructor(
    private readonly crypto: Crypto,
    private readonly clock: Clock,
  ) {}

  expired(c: GitHubConnection): boolean {
    return !!c.expiresAt && c.expiresAt <= this.clock.now();
  }

  token(c: GitHubConnection): string {
    if (this.expired(c)) throw new DomainError("conflict", "the GitHub token has expired, connect the account again");
    try {
      return this.crypto.decrypt(c.token);
    } catch {
      throw new DomainError("conflict", "the stored GitHub token cannot be read (was ENCRYPTION_KEY changed?), connect the account again");
    }
  }

  /** Runs a call to GitHub; failures leave as errors that are safe to show. */
  async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof GitHubTokenRejected) throw new DomainError("conflict", "GitHub rejected the token, connect the account again");
      if (err instanceof DomainError) throw err;
      throw upstream("GitHub could not be reached");
    }
  }
}
