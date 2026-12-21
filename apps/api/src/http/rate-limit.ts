// SPDX-License-Identifier: AGPL-3.0-only
import { HttpException } from "@nestjs/common";

/**
 * Counts failures per key in a sliding window, in memory. It slows down password guessing; it is not a firewall:
 * every server process counts for itself, so on serverless platforms the limit is per warm instance.
 */
export class FailureLimiter {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number = 15 * 60_000,
    private readonly now: () => number = Date.now,
    private readonly maxKeys: number = 10_000,
  ) {}

  get enabled() {
    return this.max > 0;
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    const list = (this.failures.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length === 0) this.failures.delete(key);
    else this.failures.set(key, list);
    return list;
  }

  /** Throws 429 when `key` already failed too often. `factor` lets one key (an address) allow more than another (an account). */
  assertAllowed(key: string, factor = 1) {
    if (!this.enabled) return;
    const list = this.recent(key);
    if (list.length >= this.max * factor) {
      const minutes = Math.max(1, Math.ceil((list[0]! + this.windowMs - this.now()) / 60_000));
      throw new HttpException({ error: "Too Many Requests", message: `too many failed attempts; try again in ${minutes} minute(s)` }, 429);
    }
  }

  fail(key: string) {
    if (!this.enabled) return;
    if (this.failures.size >= this.maxKeys && !this.failures.has(key)) this.failures.delete(this.failures.keys().next().value as string);
    const list = this.recent(key);
    list.push(this.now());
    this.failures.set(key, list);
  }

  reset(key: string) {
    this.failures.delete(key);
  }
}
