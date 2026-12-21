import { describe, expect, it } from "vitest";
import { classifyCommit, parseVersion, suggestVersion, validBranch, validTag } from "../src";

describe("classifyCommit", () => {
  it("reads Conventional Commits", () => {
    expect(classifyCommit("feat: add export")).toBe("minor");
    expect(classifyCommit("feat(api): add export\n\nlong text")).toBe("minor");
    expect(classifyCommit("fix: crash on start")).toBe("patch");
    expect(classifyCommit("chore: bump deps")).toBe("patch");
    expect(classifyCommit("Merge pull request #4 from a/b")).toBe("patch");
  });
  it("treats ! and BREAKING CHANGE as major", () => {
    expect(classifyCommit("feat!: drop the old api")).toBe("major");
    expect(classifyCommit("refactor(core)!: rename")).toBe("major");
    expect(classifyCommit("fix: x\n\nBREAKING CHANGE: the format changed")).toBe("major");
    expect(classifyCommit("fix: x\n\nBREAKING-CHANGE: the format changed")).toBe("major");
  });
  it("does not mistake text in the middle of a line for a breaking change", () => {
    expect(classifyCommit("fix: mentions BREAKING CHANGE: in prose")).toBe("patch");
  });
});

describe("suggestVersion", () => {
  it("takes the biggest change", () => {
    expect(suggestVersion("v1.2.3", ["fix: a", "feat: b"])).toMatchObject({ version: "v1.3.0", bump: "minor", counts: { major: 0, minor: 1, patch: 1 } });
    expect(suggestVersion("v1.2.3", ["fix: a", "docs: b"])).toMatchObject({ version: "v1.2.4", bump: "patch" });
    expect(suggestVersion("2.9.1", ["feat!: a", "feat: b"])).toMatchObject({ version: "3.0.0", bump: "major" });
  });
  it("keeps the prefix of the last tag and ignores pre-release parts", () => {
    expect(suggestVersion("1.0.0", ["fix: a"]).version).toBe("1.0.1");
    expect(suggestVersion("v1.0.0-rc.1", ["fix: a"]).version).toBe("v1.0.1");
  });
  it("has nothing to say without commits or with a tag that is no version", () => {
    expect(suggestVersion("v1.0.0", [])).toMatchObject({ version: null, bump: "none", reason: "no_commits" });
    expect(suggestVersion("release-2024", ["fix: a"])).toMatchObject({ version: null, reason: "tag_not_a_version" });
  });
  it("starts at v0.1.0 when there is no release yet", () => {
    expect(suggestVersion(null, ["feat: first"])).toMatchObject({ version: "v0.1.0", bump: "initial" });
  });
});

describe("names", () => {
  it("parses versions", () => {
    expect(parseVersion("v10.0.3")).toEqual({ prefix: "v", major: 10, minor: 0, patch: 3 });
    expect(parseVersion("1.2")).toBeNull();
    expect(parseVersion("99999999999999999999.0.0")).toBeNull();
  });
  it("accepts safe tag and branch names only", () => {
    for (const ok of ["v1.0.0", "1.2.3-rc.1", "release/2025.1", "a"]) expect(validTag(ok)).toBe(true);
    for (const bad of ["", "-x", "/x", "a..b", "a//b", "a/", "a.lock", "a b", "a~1", "a^", "a:b", "x".repeat(101), "v1.\n"]) expect(validTag(bad)).toBe(false);
    for (const ok of ["main", "feature/x-1", "release_1.0"]) expect(validBranch(ok)).toBe(true);
    for (const bad of ["", "-x", "a..b", "a b", "a\\b", "x".repeat(201)]) expect(validBranch(bad)).toBe(false);
  });
});
