import { describe, expect, it } from "vitest";
import { COMMANDS, hitHref, matchCommands } from "../src/palette";

describe("command palette", () => {
  it("finds commands by any words of their label", () => {
    expect(matchCommands("review start").map((c) => c.href)).toEqual(["/reviews"]);
    expect(matchCommands("xyzzy")).toEqual([]);
    expect(matchCommands("  ")).toHaveLength(COMMANDS.length);
  });

  it("links search results to their page", () => {
    expect(hitHref({ kind: "note", id: "n1" })).toBe("/knowledge?note=n1");
    expect(hitHref({ kind: "task", id: "t1" })).toBe("/tasks?task=t1");
    expect(hitHref({ kind: "project", id: "p1" })).toBe("/projects?project=p1");
    expect(hitHref({ kind: "bookmark", id: "b1" })).toBe("/knowledge?tab=bookmarks&item=b1");
    expect(hitHref({ kind: "inbox", id: "i1" })).toBe("/knowledge?tab=inbox&item=i1");
  });
});
