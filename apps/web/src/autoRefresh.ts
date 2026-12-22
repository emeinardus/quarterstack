// SPDX-License-Identifier: AGPL-3.0-only
// GitHub data is fetched again when someone looks at it and it has grown old, so nobody has to press a button.
import { api, type TrackedRepo } from "./api";

export const STALE_AFTER_MS = 10 * 60_000;
const AT_ONCE = 20;

/** Which repositories to fetch now: old ones, the oldest first, none that was just tried (a failing one keeps its old time). */
export function staleRepos(repos: Pick<TrackedRepo, "id" | "syncedAt">[], now: number, tried: ReadonlyMap<string, number>): string[] {
  const at = (r: { syncedAt: string | null }) => (r.syncedAt ? Date.parse(r.syncedAt) : 0);
  return repos
    .filter((r) => now - at(r) >= STALE_AFTER_MS && now - (tried.get(r.id) ?? 0) >= STALE_AFTER_MS)
    .sort((a, b) => at(a) - at(b))
    .slice(0, AT_ONCE)
    .map((r) => r.id);
}

const tried = new Map<string, number>();
let running: Promise<boolean> | null = null;

/** Fetches what is old, one repository per request. Resolves to true when something was asked for, so the page reloads. */
export function refreshGitHub(apiUrl: string): Promise<boolean> {
  running ??= (async () => {
    try {
      if (!navigator.onLine) return false;
      const { items } = await api<{ items: TrackedRepo[] }>(apiUrl, "/v1/github/repositories");
      const ids = staleRepos(items, Date.now(), tried);
      for (const id of ids) {
        tried.set(id, Date.now());
        // The failure is kept on the repository and shown on the GitHub page.
        await api(apiUrl, `/v1/github/repositories/${id}/sync`, { method: "POST" }).catch(() => undefined);
      }
      return ids.length > 0;
    } catch {
      return false;
    } finally {
      running = null;
    }
  })();
  return running;
}
