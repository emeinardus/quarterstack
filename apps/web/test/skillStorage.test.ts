import { describe, expect, it } from "vitest";
import type { RemoteRepo } from "../src/api";
import { ownersOf, storageChoices } from "../src/SkillStorage";

const repo = (fullName: string, extra: Partial<RemoteRepo> = {}): RemoteRepo => {
  const [owner, name] = fullName.split("/") as [string, string];
  return { id: fullName, fullName, owner, ownerType: "User", name, private: true, archived: false, defaultBranch: "main", description: null, trackedId: null, ...extra };
};

describe("choosing the skills repository", () => {
  const repos = [repo("ana/app"), repo("ana/my-skills"), repo("ana/old-skills", { archived: true }), repo("bo/lib", { canWrite: false }), repo("acme/site", { ownerType: "Organization", canWrite: true }), repo("other/x", { ownerType: "Organization", canWrite: false })];
  it("offers only repositories that can be written to, likely ones first", () => {
    expect(storageChoices(repos, "").map((r) => r.fullName)).toEqual(["ana/my-skills", "acme/site", "ana/app"]);
    expect(storageChoices(repos, " APP ").map((r) => r.fullName)).toEqual(["ana/app"]);
  });
  it("offers the account and its organizations as owners of a new one", () => {
    expect(ownersOf("ana", repos)).toEqual(["ana", "acme"]);
  });
});
