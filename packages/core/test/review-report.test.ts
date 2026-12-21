import { describe, expect, it } from "vitest";
import { buildReviewPayload, commentableLines, globMatch, InvalidReport, isCommentable, parseReport, reportMarkdown, validPattern } from "../src";

const DIFF = `diff --git a/src/a.ts b/src/a.ts
index 111..222 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,4 +1,5 @@
 line1
-old2
+new2
+new3
 line3
 line4
@@ -20,3 +21,4 @@ function x() {
 ctx
+added
 ctx2
 ctx3
\\ No newline at end of file
diff --git a/old.txt b/old.txt
deleted file mode 100644
--- a/old.txt
+++ /dev/null
@@ -1,2 +0,0 @@
-gone
-gone2
diff --git a/new file.md b/new file.md
new file mode 100644
--- /dev/null
+++ b/new file.md
@@ -0,0 +1,2 @@
+hello
+world
`;

describe("commentableLines", () => {
  it("lists the new-side lines of every hunk", () => {
    const c = commentableLines(DIFF);
    expect(c["src/a.ts"]).toEqual([
      [1, 5],
      [21, 24],
    ]);
    expect(c["old.txt"]).toBeUndefined();
    expect(c["new file.md"]).toEqual([[1, 2]]);
    expect(isCommentable(c, "src/a.ts", 3)).toBe(true);
    expect(isCommentable(c, "src/a.ts", 6)).toBe(false);
    expect(isCommentable(c, "src/a.ts", 22)).toBe(true);
    expect(isCommentable(c, "other.ts", 1)).toBe(false);
  });
  it("is not fooled by lines in a hunk that look like headers", () => {
    const d = "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,2 +1,3 @@\n a\n+++ not a header\n b\n";
    expect(commentableLines(d)["x"]).toEqual([[1, 3]]);
  });
});

describe("parseReport", () => {
  const ok = { summary: "Looks fine.", findings: [{ path: "./src/a.ts", line: 3, severity: "blocker", title: "Bug", text: "Off by one." }, { severity: "nit", text: "Typo" }] };
  it("accepts a valid report and normalises paths", () => {
    expect(parseReport(ok)).toEqual({
      summary: "Looks fine.",
      findings: [
        { path: "src/a.ts", line: 3, severity: "blocker", title: "Bug", text: "Off by one." },
        { path: null, line: null, severity: "nit", title: null, text: "Typo" },
      ],
    });
  });
  it("refuses anything that does not fit", () => {
    for (const bad of [null, [], "x", {}, { summary: "", findings: [] }, { summary: "a" }, { summary: "a", findings: "x" }, { summary: "a", findings: [1] }, { summary: "a", findings: [{ severity: "critical", text: "x" }] }, { summary: "a", findings: [{ severity: "nit", text: "" }] }, { summary: "a", findings: [{ severity: "nit", text: "x", line: 0 }] }, { summary: "a", findings: [{ severity: "nit", text: "x", line: 1.5, path: "a" }] }, { summary: "a", findings: [{ severity: "nit", text: "x", path: 5 }] }, { summary: "a".repeat(8001), findings: [] }, { summary: "a", findings: Array.from({ length: 101 }, () => ({ severity: "nit", text: "x" })) }]) {
      expect(() => parseReport(bad)).toThrow(InvalidReport);
    }
  });
});

describe("buildReviewPayload", () => {
  const c = commentableLines(DIFF);
  const report = parseReport({
    summary: "Two problems.",
    findings: [
      { path: "src/a.ts", line: 2, severity: "blocker", title: "Null", text: "Can be null." },
      { path: "src/a.ts", line: 99, severity: "hint", text: "Far away." },
      { path: null, severity: "nit", text: "Update the docs." },
    ],
  });
  it("puts findings on diff lines inline and the rest into the text; comments only", () => {
    const p = buildReviewPayload(report, c, { requestChanges: false, sha: "abcdef0123456", skill: "review" });
    expect(p.event).toBe("COMMENT");
    expect(p.comments).toEqual([{ path: "src/a.ts", line: 2, side: "RIGHT", body: "**Blocker: Null**\n\nCan be null." }]);
    expect(p.body).toContain("Two problems.");
    expect(p.body).toContain("### Further findings");
    expect(p.body).toContain("`src/a.ts:99`");
    expect(p.body).toContain("Update the docs.");
    expect(p.body).toContain("3 findings (1 blocker) · commit abcdef0 · skill review");
  });
  it("asks for changes only when requested and there is a blocker, and never approves", () => {
    expect(buildReviewPayload(report, c, { requestChanges: true, sha: "a", skill: null }).event).toBe("REQUEST_CHANGES");
    const none = parseReport({ summary: "Fine.", findings: [{ severity: "nit", text: "x" }] });
    expect(buildReviewPayload(none, c, { requestChanges: true, sha: "a", skill: null }).event).toBe("COMMENT");
    expect(buildReviewPayload(parseReport({ summary: "Fine.", findings: [] }), c, { requestChanges: true, sha: "a", skill: null }).event).toBe("COMMENT");
  });
  it("makes Markdown to copy", () => {
    const md = reportMarkdown(report, { repo: "o/r", number: 7, sha: "abcdef012" });
    expect(md).toContain("# Review of o/r#7 (abcdef0)");
    expect(md).toContain("### Blocker: Null (`src/a.ts:2`)");
  });
});

describe("patterns", () => {
  it("matches with * and nothing else", () => {
    expect(globMatch("atlas/*", "atlas/api")).toBe(true);
    expect(globMatch("atlas/*", "other/api")).toBe(false);
    expect(globMatch("release/*", "release/1.0/x")).toBe(true);
    expect(globMatch("main", "main")).toBe(true);
    expect(globMatch("main", "mainx")).toBe(false);
    expect(globMatch("a.b", "axb")).toBe(false);
    expect(globMatch("*", "anything/at/all")).toBe(true);
    expect(globMatch("ANA/*", "ana/site", true)).toBe(true);
    expect(globMatch("ANA/*", "ana/site")).toBe(false);
  });
  it("accepts only simple patterns", () => {
    for (const ok of ["*", "main", "release/*", "atlas/*-api", "a.b_c"]) expect(validPattern(ok)).toBe(true);
    for (const bad of ["", "a b", "a(b)", "x".repeat(201), "a\\b", "(?:x)"]) expect(validPattern(bad)).toBe(false);
  });
});
