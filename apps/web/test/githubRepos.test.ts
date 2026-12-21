import { describe, expect, it } from "vitest";
import type { RemoteRepo } from "../src/api";
import { filterRepos, groupByOwner } from "../src/githubRepos";

const r = (fullName: string, extra: Partial<RemoteRepo> = {}): RemoteRepo => {
  const [owner, name] = fullName.split("/") as [string, string];
  return { id: fullName, fullName, owner, ownerType: "User", name, private: false, archived: false, defaultBranch: "main", description: null, trackedId: null, ...extra };
};

describe("repository picker helpers", () => {
  const repos = [r("zeta/Web-Site", { description: "Landing Page" }), r("acme/api", { ownerType: "Organization" }), r("acme/Docs")];

  it("needs every word and ignores case", () => {
    expect(filterRepos(repos, "").length).toBe(3);
    expect(filterRepos(repos, "SITE zeta").map((x) => x.fullName)).toEqual(["zeta/Web-Site"]);
    expect(filterRepos(repos, "landing").map((x) => x.fullName)).toEqual(["zeta/Web-Site"]);
    expect(filterRepos(repos, "acme nothing")).toEqual([]);
  });

  it("groups by owner alphabetically and marks organizations", () => {
    const groups = groupByOwner(repos);
    expect(groups.map((g) => [g.owner, g.organization, g.repos.length])).toEqual([["acme", true, 2], ["zeta", false, 1]]);
  });
});
