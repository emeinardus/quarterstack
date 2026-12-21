// SPDX-License-Identifier: AGPL-3.0-only
import { DomainError, invalid } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { ReleaseActionRepository } from "../ports/repositories";
import type { UserId } from "../domain/ids";

const STALE_CLAIM_MS = 2 * 60_000;
const KEEP_KEYS_MS = 7 * 24 * 3600_000;

export const validIdempotencyKey = (k: string) => /^[A-Za-z0-9._:-]{8,128}$/.test(k);

/**
 * Runs a request once per idempotency key. A repeat with the same key returns the first answer, the same key for another
 * request is refused, and a request that is still running is answered with a conflict. A failed request frees its key.
 */
export class Idempotency {
  constructor(
    private readonly actions: ReleaseActionRepository,
    private readonly clock: Clock,
  ) {}

  async once<T>(owner: UserId, key: string | undefined, scope: string, fn: () => Promise<T>, revive: (stored: T) => T = (v) => v): Promise<{ value: T; replayed: boolean }> {
    if (key === undefined) return { value: await fn(), replayed: false };
    if (!validIdempotencyKey(key)) throw invalid("Idempotency-Key", "the key must be 8 to 128 characters: letters, digits and . _ : -");
    const now = this.clock.now();
    await this.actions.purge(new Date(now.getTime() - KEEP_KEYS_MS));
    for (let attempt = 0; attempt < 2; attempt++) {
      if (await this.actions.claim(owner, key, scope, now)) break;
      const existing = await this.actions.find(owner, key);
      if (!existing) continue;
      if (existing.scope !== scope) throw new DomainError("conflict", "this Idempotency-Key was used for a different request");
      if (existing.status === "done" && existing.response) return { value: revive(JSON.parse(existing.response) as T), replayed: true };
      if (now.getTime() - existing.createdAt.getTime() < STALE_CLAIM_MS) throw new DomainError("conflict", "the same request is still being processed");
      await this.actions.release(owner, key); // an earlier attempt died without answering
      if (attempt === 1) throw new DomainError("conflict", "the same request is still being processed");
    }
    try {
      const value = await fn();
      await this.actions.complete(owner, key, JSON.stringify(value));
      return { value, replayed: false };
    } catch (err) {
      await this.actions.release(owner, key);
      throw err;
    }
  }
}
