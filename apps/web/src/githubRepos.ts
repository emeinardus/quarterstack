// SPDX-License-Identifier: AGPL-3.0-only
import type { RemoteRepo } from "./api";

/** Every word of the query must appear in the full name or description; case does not matter. */
export function filterRepos(repos: RemoteRepo[], query: string): RemoteRepo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return repos;
  return repos.filter((r) => {
    const hay = `${r.fullName} ${r.description ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export interface OwnerGroup {
  owner: string;
  organization: boolean;
  repos: RemoteRepo[];
}

/** Groups by account or organization, alphabetical; repositories keep their order inside a group. */
export function groupByOwner(repos: RemoteRepo[]): OwnerGroup[] {
  const groups = new Map<string, OwnerGroup>();
  for (const r of repos) {
    const g = groups.get(r.owner) ?? { owner: r.owner, organization: r.ownerType === "Organization", repos: [] };
    g.repos.push(r);
    groups.set(r.owner, g);
  }
  return [...groups.values()].sort((a, b) => a.owner.localeCompare(b.owner, "de", { sensitivity: "base" }));
}
