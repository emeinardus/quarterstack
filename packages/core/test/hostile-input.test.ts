import { describe, expect, it } from "vitest";
import { buildReviewPayload, checkSkill, commentableLines, globMatch, guardReport, isCommentable, linkedPaths, parseReport } from "../src/index";

/** Generous for slow machines; the versions these tests were written against needed many seconds. */
const LIMIT_MS = 500;
function quickly<T>(fn: () => T): T {
  const start = performance.now();
  const r = fn();
  expect(performance.now() - start).toBeLessThan(LIMIT_MS);
  return r;
}

describe("patterns", () => {
  it("match with * as any text", () => {
    for (const [p, t, want] of [["*", "", true], ["a/*", "a/b/c", true], ["*/web", "ana/web", true], ["a*c", "abcbc", true], ["a*b*c", "a-b-", false], ["main", "main", true], ["main", "main2", false], ["**x", "ax", true], ["a.b", "axb", false], ["", "", true], ["ab*ba", "aba", false]] as const) {
      expect(globMatch(p, t), `${p} ~ ${t}`).toBe(want);
    }
    expect(globMatch("Ana/*", "ana/Web", true)).toBe(true);
    expect(globMatch("Ana/*", "ana/Web")).toBe(false);
  });
  it("stay fast for patterns made to be slow", () => {
    expect(quickly(() => globMatch("*a".repeat(99) + "b", "a".repeat(250)))).toBe(false);
  });
});

describe("skills made to be slow or broken", () => {
  const skill = (body: string) => checkSkill([{ path: "SKILL.md", data: new TextEncoder().encode(`---\nname: a\ndescription: b\n---\n${body}`) }]);
  it("are checked in linear time", () => {
    for (const s of ["[", "[a](", "![", "`", "[]( ", '[a](b "']) quickly(() => skill(s.repeat(Math.floor(1_000_000 / s.length))));
  });
  it("links are still found", () => {
    expect(linkedPaths("See [a](ref/a.md), ![b](<img/b.png>) and [c](./c.md#part \"title\") `[no](no.md)`\n```\n[no](no.md)\n```\n[web](https://x.org) [top](#top)")).toEqual(["ref/a.md", "img/b.png", "c.md"]);
    expect(linkedPaths("[[nested](x.md)")).toEqual(["x.md"]);
  });
  it("a broken escape in a link is only a missing file", () => {
    expect(skill("[a](%zz)").issues).toMatchObject([{ level: "warning", code: "missing_link", path: "%zz" }]);
  });
});

describe("file names that are also JavaScript names", () => {
  it("do not break a review", () => {
    for (const name of ["constructor", "__proto__", "toString"]) {
      const lines = JSON.parse(JSON.stringify(commentableLines(`diff --git a/${name} b/${name}\n--- /dev/null\n+++ b/${name}\n@@ -0,0 +1,2 @@\n+x\n+y\n`)));
      expect(isCommentable(lines, name, 2), name).toBe(true);
      expect(isCommentable({}, name, 1), name).toBe(false);
      const p = buildReviewPayload({ summary: "s", findings: [{ path: name, line: 1, severity: "nit", title: null, text: "t" }] }, {}, { requestChanges: false, sha: "a".repeat(40), skill: null });
      expect(p.comments).toEqual([]);
    }
  });
});

describe("credentials in a report", () => {
  const TOKEN = "sk-ant-oat01-secret-token-value-0123456789";
  const report = (text: string) => ({ summary: "s", findings: [{ severity: "nit", text }] });
  it("the token of the run fails the review, also encoded or split", () => {
    const spaced = TOKEN.split("").join(" ");
    for (const s of [TOKEN, spaced, TOKEN.split("").reverse().join(""), Buffer.from(TOKEN).toString("base64"), Buffer.from(`X=${TOKEN}`).toString("base64"), Buffer.from(`XY=${TOKEN}`).toString("base64url"), Buffer.from(TOKEN).toString("hex"), TOKEN.slice(0, 30), encodeURIComponent(TOKEN).replace(/-/g, "%2D")]) {
      expect(guardReport(report(`look: ${s}`), TOKEN), s).toBe(false);
    }
    expect(guardReport(report("The token is read from the environment."), TOKEN)).toBe(true);
    expect(guardReport(report("anything"), null)).toBe(true);
  });
  it("other token-like text is hidden", () => {
    const r = parseReport({ summary: "found ghp_0123456789abcdefghij0123456789abcdef in code", findings: [{ severity: "blocker", title: "github_pat_0123456789abcdefghij0123", text: "sk-ant-api03-0123456789abcdefghij is committed; send `Bearer token` instead" }] });
    expect(JSON.stringify(r)).not.toMatch(/0123456789/);
    expect(r.findings[0]!.text).toContain("Bearer token");
  });
});
