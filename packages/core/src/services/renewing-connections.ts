// SPDX-License-Identifier: AGPL-3.0-only
import type { GitHubConnection } from "../domain/github";
import type { GitHubConnectionId, UserId } from "../domain/ids";
import type { Clock, Crypto } from "../ports/infrastructure";
import type { GitHubConnectionRepository } from "../ports/repositories";

export interface RenewedToken {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number | null;
}

export interface GitHubTokenRefresher {
  refresh(refreshToken: string): Promise<RenewedToken>;
}

const EARLY_MS = 5 * 60_000;

/**
 * Hands out connections with a usable token: one about to run out (GitHub App tokens last 8 hours) is renewed
 * and saved first. GitHub accepts a refresh token only once, so renewals of one connection share a single call.
 * If renewing fails the stored connection is returned, and using it reports that it has to be connected again.
 */
export class RenewingGitHubConnections implements GitHubConnectionRepository {
  private readonly running = new Map<string, Promise<GitHubConnection>>();

  constructor(
    private readonly inner: GitHubConnectionRepository,
    private readonly refresher: GitHubTokenRefresher,
    private readonly crypto: Crypto,
    private readonly clock: Clock,
  ) {}

  async list(owner: UserId): Promise<GitHubConnection[]> {
    return Promise.all((await this.inner.list(owner)).map((c) => this.renewed(c)));
  }

  async findById(owner: UserId, id: GitHubConnectionId): Promise<GitHubConnection | null> {
    const c = await this.inner.findById(owner, id);
    return c && this.renewed(c);
  }

  async findByGitHubUser(owner: UserId, githubUserId: string): Promise<GitHubConnection | null> {
    return this.inner.findByGitHubUser(owner, githubUserId);
  }

  save(c: GitHubConnection): Promise<void> {
    return this.inner.save(c);
  }

  delete(owner: UserId, id: GitHubConnectionId): Promise<void> {
    return this.inner.delete(owner, id);
  }

  private due(c: GitHubConnection): boolean {
    return !!c.refreshToken && !!c.expiresAt && c.expiresAt.getTime() - this.clock.now().getTime() <= EARLY_MS;
  }

  private renewed(c: GitHubConnection): Promise<GitHubConnection> {
    if (!this.due(c)) return Promise.resolve(c);
    let run = this.running.get(c.id);
    if (!run) {
      run = this.renew(c).finally(() => this.running.delete(c.id));
      this.running.set(c.id, run);
    }
    return run;
  }

  private async renew(seen: GitHubConnection): Promise<GitHubConnection> {
    // Read again: another request or instance may have renewed it in the meantime.
    const c = (await this.inner.findById(seen.userId, seen.id)) ?? seen;
    if (!this.due(c)) return c;
    try {
      const t = await this.refresher.refresh(this.crypto.decrypt(c.refreshToken!));
      const now = this.clock.now();
      const next: GitHubConnection = {
        ...c,
        token: this.crypto.encrypt(t.accessToken),
        refreshToken: t.refreshToken ? this.crypto.encrypt(t.refreshToken) : null,
        expiresAt: t.expiresInSeconds ? new Date(now.getTime() + t.expiresInSeconds * 1000) : null,
        updatedAt: now,
      };
      await this.inner.save(next);
      return next;
    } catch {
      // Possibly another instance used the refresh token first; its result is then in the database.
      return (await this.inner.findById(seen.userId, seen.id)) ?? c;
    }
  }
}
