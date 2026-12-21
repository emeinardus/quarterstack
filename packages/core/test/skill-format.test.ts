import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { readSkillZip, writeSkillZip } from "../src/services/skill-archive";
import { checkSkill, isArchiveJunk, lineDiff, linkedPaths, parseFrontmatter, renameInSkillMd, skillPathProblem, skillTemplate, textOf } from "../src/services/skill-format";

const f = (path: string, text: string) => ({ path, data: strToU8(text) });
const md = (extra = "", name = "pdf-tools", description = "Fill and merge PDF files") => f("SKILL.md", `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\n# Body\n`);
const errors = (files: ReturnType<typeof f>[]) => checkSkill(files).issues.filter((i) => i.level === "error").map((i) => i.code);

describe("skill paths", () => {
  it("accepts ordinary relative paths", () => {
    for (const p of ["SKILL.md", "scripts/run.py", "reference/guide.md", "a/b/c/d.txt", "Übersicht.md"]) expect(skillPathProblem(p), p).toBeNull();
  });
  it("rejects anything that could leave the folder or break on another system", () => {
    for (const p of ["", "/etc/passwd", "../x", "a/../b", "a/./b", "a//b", "a\\b", "C:/x", ".git/config", "a/.hidden", "x\u0000y", "a/b ", "con?.txt", "a".repeat(201), "a/b/c/d/e/f/g/h/i.txt"]) expect(skillPathProblem(p), JSON.stringify(p)).not.toBeNull();
  });
});

describe("front matter", () => {
  it("reads name and description, also long and quoted values", () => {
    const fm = parseFrontmatter('---\nname: a-b\ndescription: >\n  first\n  second\nlicense: "MIT"\n---\nText\n');
    expect(fm).toMatchObject({ data: { name: "a-b", description: "first second\n", license: "MIT" }, body: "Text\n" });
    expect(parseFrontmatter("---\r\nname: x\r\n---\r\nBody")).toMatchObject({ data: { name: "x" }, body: "Body" });
  });
  it("explains what is wrong", () => {
    expect(parseFrontmatter("# no front matter")).toHaveProperty("problem");
    expect(parseFrontmatter("---\nname: x\n")).toHaveProperty("problem");
    expect(parseFrontmatter("---\nname: [unclosed\n---\n")).toHaveProperty("problem");
    expect(parseFrontmatter("---\n- a\n- b\n---\n")).toHaveProperty("problem");
  });
  it("refuses YAML that expands into huge structures", () => {
    const bomb = ["---", "a: &a [x,x,x,x,x,x,x,x,x,x]", ...Array.from({ length: 12 }, (_, i) => `b${i}: [*a,*a,*a,*a,*a,*a,*a,*a,*a,*a,*a,*a]`), "---", ""].join("\n");
    expect(parseFrontmatter(bomb)).toHaveProperty("problem");
  });
});

describe("checking a skill", () => {
  it("passes a valid skill", () => {
    expect(checkSkill([md(), f("scripts/x.py", "print(1)")])).toMatchObject({ name: "pdf-tools", description: "Fill and merge PDF files", issues: [] });
  });
  it("needs SKILL.md with exactly that name", () => {
    expect(errors([f("a.md", "x")])).toEqual(["no_skill_md"]);
    expect(errors([f("skill.md", "x")])).toEqual(["no_skill_md"]);
    expect(errors([f("sub/SKILL.md", "x")])).toEqual(["no_skill_md"]);
  });
  it("applies the name and description rules", () => {
    expect(errors([md("", "Bad_Name")])).toEqual(["name"]);
    expect(errors([md("", "x".repeat(65))])).toEqual(["name"]);
    expect(errors([md("", "my-claude-helper")])).toEqual(["name"]);
    expect(errors([md("", "anthropic-tools")])).toEqual(["name"]);
    expect(errors([md("", "ok", '""')])).toEqual(["description"]);
    expect(errors([md("", "ok", "x".repeat(1025))])).toEqual(["description"]);
    expect(errors([md("", "ok", "use <b>this</b>")])).toEqual(["description"]);
    expect(errors([md("", "ok", "when a < b and b > c")])).toEqual([]);
  });
  it("rejects duplicate paths, bad paths and oversize files", () => {
    expect(errors([md(), f("a.txt", "1"), f("A.txt", "2")])).toContain("duplicate_path");
    expect(errors([md(), f("../x", "1")])).toContain("bad_path");
    expect(errors([md(), { path: "big.bin", data: new Uint8Array(1_048_577) }])).toContain("file_too_large");
    expect(errors([md(), ...Array.from({ length: 100 }, (_, i) => f(`f${i}.txt`, "x"))])).toContain("too_many_files");
  });
  it("warns, but does not fail, when a linked file is missing", () => {
    const main = f("SKILL.md", "---\nname: x\ndescription: d\n---\nSee [guide](reference/guide.md#top), [site](https://example.org), [here](#a), `[no](code.md)`.\n```\n[no](fenced.md)\n```\n");
    const r = checkSkill([main]);
    expect(r.issues).toEqual([{ level: "warning", code: "missing_link", message: expect.stringContaining("reference/guide.md"), path: "reference/guide.md" }]);
    expect(checkSkill([main, f("reference/guide.md", "g")]).issues).toEqual([]);
  });
  it("lists link targets outside code only", () => {
    expect(linkedPaths("[a](./one.md) ![i](img/p.png \"t\") [b](mailto:x@y.z) `[c](no.md)`")).toEqual(["one.md", "img/p.png"]);
  });
});

describe("helpers", () => {
  it("builds a template that passes the checks", () => {
    expect(checkSkill([f("SKILL.md", skillTemplate("my-skill", 'Does "things": and more'))])).toMatchObject({ name: "my-skill", description: 'Does "things": and more', issues: [] });
  });
  it("renames only the name line", () => {
    const text = "---\nname: old\ndescription: keep me\nname2: x\n---\n\nname: old (in the body)\n";
    expect(renameInSkillMd(text, "new")).toBe("---\nname: new\ndescription: keep me\nname2: x\n---\n\nname: old (in the body)\n");
    expect(renameInSkillMd("no front matter", "new")).toBeNull();
  });
  it("tells text from binary", () => {
    expect(textOf(strToU8("Grüße"))).toBe("Grüße");
    expect(textOf(new Uint8Array([0x89, 0x50, 0x00, 0x47]))).toBeNull();
    expect(textOf(new Uint8Array([0xff, 0xfe, 0x41]))).toBeNull();
  });
  it("knows archive junk", () => {
    expect(isArchiveJunk("__MACOSX/x/._SKILL.md")).toBe(true);
    expect(isArchiveJunk("a/.DS_Store")).toBe(true);
    expect(isArchiveJunk("a/SKILL.md")).toBe(false);
  });
});

describe("line diff", () => {
  const show = (a: string, b: string) => lineDiff(a, b).map((d) => ({ same: " ", add: "+", del: "-" })[d.t] + d.line).join("|");
  it("shows additions, removals and unchanged lines", () => {
    expect(show("a\nb\nc", "a\nx\nc")).toBe(" a|-b|+x| c");
    expect(show("a", "a\nb")).toBe(" a|+b");
    expect(show("a\nb", "b")).toBe("-a| b");
    expect(show("same", "same")).toBe(" same");
  });
  it("does not choke on long different texts", () => {
    const long = (p: string) => Array.from({ length: 2500 }, (_, i) => p + i).join("\n");
    const d = lineDiff(long("a"), long("b"));
    expect(d.filter((x) => x.t === "del")).toHaveLength(2500);
    expect(d.filter((x) => x.t === "add")).toHaveLength(2500);
  });
});

describe("zip archives", () => {
  const files = [md(), f("scripts/run.py", "print(1)"), { path: "img/dot.png", data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]) }];
  it("round-trips with the skill inside a named folder", () => {
    const zip = writeSkillZip("pdf-tools", files, new Date("2026-12-21T10:00:00Z"));
    const back = readSkillZip(zip);
    expect(back.map((x) => x.path).sort()).toEqual(["SKILL.md", "img/dot.png", "scripts/run.py"]);
    expect(back.find((x) => x.path === "img/dot.png")!.data).toEqual(files[2]!.data);
    expect(writeSkillZip("pdf-tools", files, new Date("2026-12-21T10:00:00Z"))).toEqual(zip);
  });
  it("also reads a zip with the folder at the top and drops junk", () => {
    const zip = zipSync({ "SKILL.md": md().data, "__MACOSX/._SKILL.md": strToU8("x"), ".DS_Store": strToU8("x"), "docs/a.md": strToU8("a") });
    expect(readSkillZip(zip).map((x) => x.path).sort()).toEqual(["SKILL.md", "docs/a.md"]);
  });
  it("hands bad paths on to the checks instead of writing anything", () => {
    const zip = zipSync({ "SKILL.md": md().data, "../evil.sh": strToU8("x"), "/abs.txt": strToU8("y") });
    const paths = readSkillZip(zip).map((x) => x.path);
    expect(paths).toContain("../evil.sh");
    expect(errors(readSkillZip(zip))).toContain("bad_path");
  });
  it("refuses zips that are broken, too large or unpack too large", () => {
    expect(() => readSkillZip(strToU8("not a zip"))).toThrow("not a readable zip");
    expect(() => readSkillZip(zipSync({ "SKILL.md": new Uint8Array(1_048_577) }))).toThrow("larger than 1 MiB");
    const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`f${i}.bin`, new Uint8Array(1_000_000)]));
    expect(() => readSkillZip(zipSync(many))).toThrow("more than 8 MiB");
    expect(() => readSkillZip(new Uint8Array(13_000_000))).toThrow("larger than 12 MiB");
  });
});
