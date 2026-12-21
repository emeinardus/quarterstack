import { describe, expect, it } from "vitest";
import { extractLinks, extractTags, renameLinks, titleKey } from "../src";

describe("note links", () => {
  it("finds [[links]] with and without shown text, once each", () => {
    const md = "See [[Roadmap]] and [[ roadmap |the plan]] or [[Ideen  Liste]]. [[a]]";
    expect(extractLinks(md)).toEqual([
      { title: "Roadmap", key: "roadmap" },
      { title: "Ideen Liste", key: "ideen liste" },
      { title: "a", key: "a" },
    ]);
  });

  it("ignores links in code and malformed ones", () => {
    const md = "`[[inline]]`\n```\n[[fenced]]\n```\n[[]] [[ ]] [[a\nb]] [single]";
    expect(extractLinks(md)).toEqual([]);
  });

  it("finds #tags in words, lower-cased, but not headings, anchors or numbers", () => {
    const md = "# Heading\nWork on #Backend and (#ux) today, #ops/db #über-test\nhttps://x.org/page#section #123 mail#tag `#code`\n```\n#fenced\n```";
    expect(extractTags(md).sort()).toEqual(["backend", "ops/db", "ux", "über-test"].sort());
  });

  it("compares titles without case and spacing differences", () => {
    expect(titleKey("  Mein   Titel ")).toBe("mein titel");
    expect(titleKey("ÄPFEL")).toBe("äpfel");
  });

  it("renames links but not code, and keeps shown text", () => {
    const md = "[[Alt]] and [[ alt |shown]] and [[Other]]\n`[[Alt]]`\n```\n[[Alt]]\n```";
    expect(renameLinks(md, "Alt", "Neu $1")).toBe("[[Neu $1]] and [[Neu $1|shown]] and [[Other]]\n`[[Alt]]`\n```\n[[Alt]]\n```");
  });
});
