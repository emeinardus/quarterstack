import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown } from "../src/markdown";

describe("markdown subset", () => {
  it("parses headings, paragraphs and lists", () => {
    const b = parseMarkdown("# Titel\n\nErste Zeile\nzweite Zeile\n\n- a\n- b\n\n1. eins\n2. zwei\n\n> zitat\n\n---");
    expect(b.map((x) => x.t)).toEqual(["h", "p", "ul", "ol", "quote", "hr"]);
    expect(b[0]).toMatchObject({ level: 1 });
    expect(b[1]).toEqual({ t: "p", c: [{ t: "text", v: "Erste Zeile zweite Zeile" }] });
    expect((b[2] as { items: unknown[] }).items).toHaveLength(2);
    expect((b[3] as { items: unknown[] }).items).toHaveLength(2);
  });

  it("parses fenced code verbatim, without interpreting its content", () => {
    const b = parseMarkdown("```\n# kein Titel\n**nicht fett**\n```\nDanach");
    expect(b[0]).toEqual({ t: "code", v: "# kein Titel\n**nicht fett**" });
    expect(b[1]!.t).toBe("p");
  });

  it("parses inline styles", () => {
    expect(parseInline("a **fett** und *kursiv* und `code`")).toEqual([
      { t: "text", v: "a " }, { t: "strong", c: [{ t: "text", v: "fett" }] },
      { t: "text", v: " und " }, { t: "em", c: [{ t: "text", v: "kursiv" }] },
      { t: "text", v: " und " }, { t: "code", v: "code" },
    ]);
    expect(parseInline("snake_case_name")).toEqual([{ t: "text", v: "snake_case_name" }]);
    expect(parseInline("2 * 3 * 4")).toEqual([{ t: "text", v: "2 * 3 * 4" }]);
    expect(parseInline("\\*kein stern\\*")).toEqual([{ t: "text", v: "*kein stern*" }]);
  });

  it("allows only safe link targets and keeps HTML as text", () => {
    expect(parseInline("[ok](https://example.org/a?b=1)")[0]).toMatchObject({ t: "link", href: "https://example.org/a?b=1" });
    expect(parseInline("[mail](mailto:a@example.org)")[0]).toMatchObject({ t: "link" });
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "//evil.example", "vbscript:x"]) {
      expect(parseInline(`[x](${bad})`).every((n) => n.t !== "link")).toBe(true);
    }
    const html = parseInline("<img src=x onerror=alert(1)> <script>x</script>");
    expect(html).toEqual([{ t: "text", v: "<img src=x onerror=alert(1)> <script>x</script>" }]);
  });

  it("copes with unfinished markup", () => {
    expect(() => parseMarkdown("**offen\n`auch offen\n[kaputt](\n```\nnie geschlossen")).not.toThrow();
    expect(parseMarkdown("")).toEqual([]);
  });
});

describe("note links and tags", () => {
  it("parses [[links]] with and without shown text", () => {
    expect(parseInline("see [[Roadmap]] and [[ Plan  B |the plan]]")).toEqual([
      { t: "text", v: "see " },
      { t: "wikilink", title: "Roadmap", label: "Roadmap" },
      { t: "text", v: " and " },
      { t: "wikilink", title: "Plan B", label: "the plan" },
    ]);
  });

  it("parses #tags at word starts only", () => {
    expect(parseInline("work on #Backend (#ux) page#anchor #123")).toEqual([
      { t: "text", v: "work on " },
      { t: "tag", tag: "backend" },
      { t: "text", v: " (" },
      { t: "tag", tag: "ux" },
      { t: "text", v: ") page#anchor #123" },
    ]);
  });

  it("leaves code alone and does not break ordinary links", () => {
    expect(parseInline("`[[x]] #y` and [text](https://example.org)")).toEqual([
      { t: "code", v: "[[x]] #y" },
      { t: "text", v: " and " },
      { t: "link", href: "https://example.org", c: [{ t: "text", v: "text" }] },
    ]);
    expect(parseInline("[[ ]] [[]]")).toEqual([{ t: "text", v: "[[ ]] [[]]" }]);
  });
});
