import { describe, expect, it } from "vitest";
import { STALE_AFTER_MS, staleRepos } from "../src/autoRefresh";

const now = Date.parse("2026-12-22T12:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();

describe("automatic refresh of GitHub data", () => {
  it("takes what is older than ten minutes or was never fetched, the oldest first", () => {
    const repos = [{ id: "fresh", syncedAt: ago(60_000) }, { id: "old", syncedAt: ago(STALE_AFTER_MS) }, { id: "never", syncedAt: null }];
    expect(staleRepos(repos, now, new Map())).toEqual(["never", "old"]);
  });
  it("does not try one again right away, so a failing repository is not asked on every view", () => {
    expect(staleRepos([{ id: "broken", syncedAt: null }], now, new Map([["broken", now - 60_000]]))).toEqual([]);
  });
  it("takes at most twenty at once", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: String(i), syncedAt: null }));
    expect(staleRepos(many, now, new Map())).toHaveLength(20);
  });
});
