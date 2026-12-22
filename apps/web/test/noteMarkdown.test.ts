import { describe, expect, it } from "vitest";
import { survivesEditor, toDocument, toMarkdown } from "../src/noteMarkdown";

const trip = (s: string) => toMarkdown(toDocument(s));

describe("notes between Markdown and the editor", () => {
  it.each([
    "# Titel\n\nText mit **fett**, *kursiv*, `code` und ~~weg~~.",
    "Siehe [[Andere Notiz]] und [[Titel|Text]] #tag/x #qd",
    "- a\n- b\n  - c\n\n1. eins\n2. zwei",
    "- [ ] offen\n- [x] fertig\n  - [ ] darunter",
    "> Zitat\n> weiter",
    "```ts\nconst a = '<b>' && x_y;\n```",
    "| a   | b   |\n| --- | --- |\n| 1   | 2   |",
    "snake_case_name, 2 * 3 < 5 & x > y, [kein link], AT&T",
    "Zeile eins\nZeile zwei",
    "Hallo  \nharter Umbruch",
    "[Link](https://example.org/a_b?x=1&y=2) und https://auto.example.org/x",
    "![Bild](https://x.y/z.png)",
    "a\n\n---\n\nb",
    "#tag am Anfang",
    "Kosten: 5 € (~10 %) – ok! 100 % sicher?",
    "",
  ])("leaves %j as it is", (s) => {
    expect(trip(s)).toBe(s);
    expect(survivesEditor(s)).toBe(true);
  });

  it("text that looks like Markdown stays text", () => {
    for (const typed of ["*kein kursiv*", "_auch nicht_", "# keine Überschrift", "- keine Liste", "1. keine Nummer", "> kein Zitat", "`kein code`", "[x](https://a.b)", "[[kein Link]]", "&lt; steht so da", "<b>kein html</b>", "C:\\*neu", "---", "~~da~~", "| a | b |"]) {
      const md = toMarkdown({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: typed }] }] });
      const back = toDocument(md);
      expect(back.content?.map((b) => b.type), `${typed} -> ${md}`).toEqual(["paragraph"]);
      expect(back.content![0]!.content!.map((n) => n.text).join(""), md).toBe(typed);
    }
  });

  it("says when a note is better edited as text", () => {
    expect(survivesEditor("See [docs][1]\n\n[1]: https://example.org/docs")).toBe(false);
    expect(survivesEditor("<details><summary>More</summary>text</details>")).toBe(false);
  });
});
