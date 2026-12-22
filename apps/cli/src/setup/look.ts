// SPDX-License-Identifier: AGPL-3.0-only
/** How the wizard looks: colours with a meaning, the banner, line breaks. Text in, text out. */

const code = (on: boolean, open: string, close: string) => (text: string) => (on && text ? `\x1b[${open}m${text}\x1b[${close}m` : text);

export function colors(on: boolean) {
  return {
    bold: code(on, "1", "22"),
    dim: code(on, "38;5;246", "39"),
    accent: code(on, "38;5;115", "39"),
    good: code(on, "38;5;114", "39"),
    warn: code(on, "38;5;215", "39"),
    bad: code(on, "38;5;203", "39"),
    link: code(on, "4;38;5;75", "24;39"),
  };
}
export type Colors = ReturnType<typeof colors>;

export type Kind = "help" | "question" | "prompt";

/** Green is done, red is wrong, orange needs attention, blue can be opened, grey explains. */
export function paint(text: string, c: Colors, kind?: Kind): string {
  return text
    .split("\n")
    .map((line) => {
      const linked = (rest: string, base: (s: string) => string) => rest.split(/(https?:\/\/[^\s"„“)]*[^\s"„“).,:;])/).map((p, i) => (i % 2 ? c.link(p) : base(p))).join("");
      const mark = /^(\s*)([✓✗!])( .*)$/.exec(line);
      if (mark) {
        const [, space, sign, rest] = mark as unknown as [string, string, string, string];
        const tone = sign === "✓" ? c.good : sign === "✗" ? c.bad : c.warn;
        return `${space}${tone(c.bold(sign))}${linked(rest, sign === "✗" ? c.bad : (s) => s)}`;
      }
      if (kind === "question") return `${c.accent("?")} ${c.bold(line)}`;
      if (kind === "prompt") return line.replace(/^(\n*)(.*?)> $/, (_all, gap: string, rest: string) => `${gap}${c.dim(rest)}${c.accent("❯ ")}`);
      // Things to enter elsewhere stand out from the explanation around them.
      const field = /^(\s{2,})([^:]{2,32}:)(\s+\S.*)$/.exec(line);
      if (field && kind === "help") return `${field[1]}${c.dim(field[2]!)}${linked(field[3]!, c.bold)}`;
      const bullet = /^(\s*)(•|-|\d+\.)( .*)$/.exec(line);
      const base = kind === "help" ? c.dim : (s: string) => s;
      if (bullet) return `${bullet[1]}${c.accent(bullet[2]!)}${linked(bullet[3]!, base)}`;
      return linked(line, base);
    })
    .join("\n");
}

/** Breaks at spaces, so that no word is torn apart at the edge of the window. */
export function wrap(text: string, width: number): string[] {
  return text.split("\n").flatMap((line) => {
    const out: string[] = [];
    let now = "";
    for (const word of line.split(" ")) {
      if (now && now.length + 1 + word.length > width) {
        out.push(now);
        now = word;
      } else now = now ? `${now} ${word}` : word;
    }
    return [...out, now];
  });
}

/** Capitals of five dots height. A program cannot make the font of a terminal larger, but it can draw letters. */
const FONT: Record<string, string> = {
  A: ".##./#..#/####/#..#/#..#",
  B: "###./#..#/###./#..#/###.",
  C: ".###/#.../#.../#.../.###",
  D: "###./#..#/#..#/#..#/###.",
  E: "####/#.../###./#.../####",
  F: "####/#.../###./#.../#...",
  G: ".###/#.../#.##/#..#/.###",
  H: "#..#/#..#/####/#..#/#..#",
  I: "#/#/#/#/#",
  J: "..#/..#/..#/#.#/.#.",
  K: "#..#/#.#./##../#.#./#..#",
  L: "#../#../#../#../###",
  M: "#...#/##.##/#.#.#/#...#/#...#",
  N: "#..#/##.#/#.##/#..#/#..#",
  O: ".##./#..#/#..#/#..#/.##.",
  P: "###./#..#/###./#.../#...",
  Q: ".##./#..#/#..#/#.##/.###",
  R: "###./#..#/###./#.#./#..#",
  S: ".###/#.../.##./...#/###.",
  T: "###/.#./.#./.#./.#.",
  U: "#..#/#..#/#..#/#..#/.##.",
  V: "#.#/#.#/#.#/#.#/.#.",
  W: "#...#/#...#/#.#.#/##.##/#...#",
  X: "#.#/#.#/.#./#.#/#.#",
  Y: "#.#/#.#/.#./.#./.#.",
  Z: "####/..#./.#../#.../####",
  "-": ".../.../###/.../...",
  "!": "#/#/#/./#",
  "?": "##./..#/.#./.../.#.",
  " ": "../../../../..",
};
const DOTS: Record<string, string> = { Ä: "A", Ö: "O", Ü: "U" };

/** The text three lines high, or null where it does not fit or has other characters. */
export function large(text: string, columns: number): string[] | null {
  const letters = [...text.toUpperCase()].map((ch) => {
    const glyph = FONT[DOTS[ch] ?? ch]?.split("/");
    return glyph && [DOTS[ch] ? "#..#" : ".".repeat(glyph[0]!.length), ...glyph];
  });
  if (letters.some((l) => !l)) return null;
  const dots = [0, 1, 2, 3, 4, 5].map((y) => letters.map((l) => l![y]).join("."));
  if (dots[0]!.length + 2 > columns) return null;
  // Two dots share one character: the upper and the lower half of a block.
  return [0, 2, 4].map((y) => [...dots[y]!].map((up, x) => (up === "#" ? (dots[y + 1]![x] === "#" ? "█" : "▀") : dots[y + 1]![x] === "#" ? "▄" : " ")).join("").trimEnd());
}

/** Lines that are too long are broken; what somebody may copy, set off by two spaces, stays in one piece. */
export const fit = (text: string, columns: number) =>
  text
    .split("\n")
    .flatMap((line) => {
      if (line.length <= columns || /^\s{2}/.test(line)) return [line];
      const hang = /^(•|\d+\.|[✓✗!]) +/.exec(line)?.[0].length ?? 0;
      return wrap(line.slice(hang), columns - hang).map((l, i) => (i ? " ".repeat(hang) : line.slice(0, hang)) + l);
    })
    .join("\n");
