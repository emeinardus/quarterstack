// SPDX-License-Identifier: AGPL-3.0-only
/**
 * A small Markdown subset for note previews, parsed into a tree. The tree is rendered with React
 * elements only (see Markdown.tsx); HTML in the source stays plain text, so nothing can be injected.
 * Supported: headings, paragraphs, bold, italic, inline code, code blocks, links (http, https, mailto),
 * bullet and numbered lists, block quotes, horizontal rules.
 */
export type Inline =
  | { t: "text"; v: string }
  | { t: "code"; v: string }
  | { t: "strong"; c: Inline[] }
  | { t: "em"; c: Inline[] }
  | { t: "link"; href: string; c: Inline[] }
  /** [[Title]] or [[Title|shown text]]: a link to another note. */
  | { t: "wikilink"; title: string; label: string }
  | { t: "tag"; tag: string };

export type Block =
  | { t: "h"; level: 1 | 2 | 3 | 4 | 5 | 6; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "ul"; items: Inline[][] }
  | { t: "ol"; items: Inline[][] }
  | { t: "quote"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "hr" };

const SAFE_URL = /^(https?:\/\/|mailto:)[^\s<>"']+$/i;

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ t: "text", v: text });
    text = "";
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "\\" && i + 1 < src.length && /[\\`*_\[\]()#>-]/.test(src[i + 1]!)) {
      text += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      const end = src.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ t: "code", v: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (src.startsWith("**", i)) {
      const end = src.indexOf("**", i + 2);
      if (end > i + 2) {
        flush();
        out.push({ t: "strong", c: parseInline(src.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if ((ch === "*" || ch === "_") && src[i + 1] !== " " && src[i + 1] !== ch) {
      const end = src.indexOf(ch, i + 1);
      const wordInside = ch === "_" && i > 0 && /\w/.test(src[i - 1]!);
      if (end > i + 1 && !wordInside && src[end - 1] !== " ") {
        flush();
        out.push({ t: "em", c: parseInline(src.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (ch === "[" && src[i + 1] === "[") {
      const w = /^\[\[([^\[\]\n|]{1,200})(?:\|([^\[\]\n]*))?\]\]/.exec(src.slice(i));
      const title = w?.[1]?.trim().replace(/\s+/g, " ");
      if (w && title) {
        flush();
        out.push({ t: "wikilink", title, label: w[2]?.trim() || title });
        i += w[0].length;
        continue;
      }
    }
    if (ch === "#" && (i === 0 || /[\s(\[{>,;]/.test(src[i - 1]!))) {
      const tag = /^#([\p{L}_][\p{L}\p{N}_/-]{0,39})(?![\p{L}\p{N}_/-])/u.exec(src.slice(i));
      if (tag) {
        flush();
        out.push({ t: "tag", tag: tag[1]!.toLowerCase() });
        i += tag[0].length;
        continue;
      }
    }
    if (ch === "[") {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(src.slice(i));
      if (m && SAFE_URL.test(m[2]!)) {
        flush();
        out.push({ t: "link", href: m[2]!, c: parseInline(m[1]!) });
        i += m[0].length;
        continue;
      }
    }
    text += ch;
    i++;
  }
  flush();
  return out;
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const endPara = () => {
    if (para.length) blocks.push({ t: "p", c: parseInline(para.join(" ")) });
    para = [];
  };
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]!;
    if (/^```/.test(line)) {
      endPara();
      const code: string[] = [];
      n++;
      while (n < lines.length && !/^```/.test(lines[n]!)) code.push(lines[n++]!);
      blocks.push({ t: "code", v: code.join("\n") });
      continue;
    }
    if (line.trim() === "") {
      endPara();
      continue;
    }
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      endPara();
      blocks.push({ t: "h", level: h[1]!.length as 1, c: parseInline(h[2]!) });
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      endPara();
      blocks.push({ t: "hr" });
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      endPara();
      const prev = blocks[blocks.length - 1];
      if (prev?.t === "quote" && lines[n - 1]?.startsWith(">")) prev.c.push({ t: "text", v: " " }, ...parseInline(quote[1]!));
      else blocks.push({ t: "quote", c: parseInline(quote[1]!) });
      continue;
    }
    const li = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      endPara();
      const kind = /\d/.test(li[1]!) ? "ol" : "ul";
      const prev = blocks[blocks.length - 1];
      const item = parseInline(li[2]!);
      if (prev?.t === kind && /^\s*([-*+]|\d+[.)])\s+/.test(lines[n - 1] ?? "")) prev.items.push(item);
      else blocks.push({ t: kind, items: [item] });
      continue;
    }
    para.push(line.trim());
  }
  endPara();
  return blocks;
}
