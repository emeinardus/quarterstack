// SPDX-License-Identifier: AGPL-3.0-only
// Notes are stored as Markdown. The editor works on a document tree; this file turns one into the other, and says
// when a note holds something the tree cannot keep. No browser needed, so all of it is tested.
import { InputRule, Node, type AnyExtension, type JSONContent } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

const WIKILINK = /^\[\[([^[\]\n|]{1,200})(?:\|([^[\]\n]*))?\]\]/;

/** [[Title]] or [[Title|shown text]]: one piece in the editor, a click opens the note. */
export const WikiLink = Node.create({
  name: "wikilink",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ title: { default: "" }, label: { default: null } }),
  parseHTML: () => [{ tag: "a[data-wikilink]", getAttrs: (el) => ({ title: el.getAttribute("data-wikilink"), label: el.getAttribute("data-label") }) }],
  renderHTML: ({ node }) => ["a", { "data-wikilink": node.attrs.title, ...(node.attrs.label && { "data-label": node.attrs.label }), class: "wikilink", role: "link" }, node.attrs.label || node.attrs.title],
  renderText: ({ node }) => (node.attrs.label ? `[[${node.attrs.title}|${node.attrs.label}]]` : `[[${node.attrs.title}]]`),
  addInputRules() {
    return [
      new InputRule({
        find: /\[\[([^[\]\n|]{1,200})(?:\|([^[\]\n]*))?\]\]$/,
        handler: ({ range, match, chain }) => {
          const title = match[1]?.trim();
          if (title) chain().deleteRange(range).insertContentAt(range.from, { type: "wikilink", attrs: { title, label: match[2]?.trim() || null } }).run();
        },
      }),
    ];
  },
  markdownTokenizer: {
    name: "wikilink",
    level: "inline",
    start: (src: string) => src.indexOf("[["),
    tokenize: (src: string) => {
      const m = WIKILINK.exec(src);
      return m?.[1]?.trim() ? { type: "wikilink", raw: m[0], title: m[1].trim(), label: m[2]?.trim() || null } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("wikilink", { title: token.title, label: token.label }),
  renderMarkdown: (node) => (node.attrs?.label ? `[[${node.attrs.title}|${node.attrs.label}]]` : `[[${node.attrs?.title}]]`),
});

/** Pictures by address. They are loaded without telling the other side where they are shown. */
export const Picture = Node.create({
  name: "picture",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ src: { default: "" }, alt: { default: "" }, title: { default: null } }),
  parseHTML: () => [{ tag: "img[src]" }],
  renderHTML: ({ node }) => (/^https:\/\//i.test(node.attrs.src) ? ["img", { src: node.attrs.src, alt: node.attrs.alt, title: node.attrs.title, loading: "lazy", referrerpolicy: "no-referrer" }] : ["span", { class: "chip" }, node.attrs.alt || node.attrs.src]),
  markdownTokenName: "image",
  parseMarkdown: (token, helpers) => helpers.createNode("picture", { src: token.href, alt: token.text, title: token.title || null }),
  renderMarkdown: (node) => `![${node.attrs?.alt ?? ""}](${node.attrs?.src}${node.attrs?.title ? ` "${node.attrs.title}"` : ""})`,
});

export const noteExtensions: AnyExtension[] = [
  StarterKit.configure({ underline: false, link: { openOnClick: false, autolink: true, defaultProtocol: "https" } }),
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { resizable: false } }),
  WikiLink,
  Picture,
];

const manager = new MarkdownManager({ extensions: noteExtensions });

/**
 * The library escapes every character that could mean something, everywhere (snake\_case, 3 &lt; 5). Notes are read
 * as plain text too, in GitHub or an editor, so only what would really be read differently is escaped.
 */
function escapeText(text: string, startsLine: boolean): string {
  let out = text
    .replace(/\\(?=[!-/:-@[-`{-~])/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/(?<=\S)\*|\*(?=\S)/g, "\\*")
    .replace(/(?<![\p{L}\p{N}])_(?=\S)|(?<=\S)_(?![\p{L}\p{N}])/gu, "\\_")
    .replace(/~~/g, "\\~\\~")
    .replace(/\[(?=\[|[^\]\n]*\](?:\(|\[|:))/g, "\\[")
    .replace(/&(?=#?\w+;)/g, "&amp;")
    .replace(/<(?=[a-z/!?])/gi, "\\<");
  if (startsLine) out = out.replace(/^(\s*)(#{1,6}(?=\s|$)|[-+*](?=\s|$)|>|={3,}|-{3,}|\|)/, "$1\\$2").replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, "$1\\$2");
  return out;
}

type Internals = { encodeTextForMarkdown(text: string, node: JSONContent, parent?: JSONContent): string; codeTypes: Set<string> };
const internals = manager as unknown as Internals;
internals.encodeTextForMarkdown = (text, node, parent) => {
  const code = (parent?.type && internals.codeTypes.has(parent.type)) || (node.marks ?? []).some((m) => internals.codeTypes.has(m.type));
  if (code) return text;
  const siblings = parent?.content ?? [];
  const at = siblings.indexOf(node);
  const link = node.marks?.find((m) => m.type === "link");
  if (link && link.attrs?.href === text) return text;
  return escapeText(text, parent?.type === "paragraph" && (at === 0 || siblings[at - 1]?.type === "hardBreak"));
};

export const toDocument = (markdown: string): JSONContent => manager.parse(markdown);

export function toMarkdown(doc: JSONContent): string {
  return manager
    .serialize(doc)
    .replace(/\[(https?:\/\/[^\]\s]+)\]\(\1\)/g, "$1") // an address stays an address
    .replace(/\n{3,}(?=\|)/g, "\n\n")
    .replace(/^\n+|\s+$/g, "");
}

/** What is left when all marks are taken away: the same before and after, or the editor would lose something. */
const substance = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|[\s\\|*_\-+=#>`~:.\d]/g, "");

/** False for notes with Markdown the editor does not know, such as link references or HTML. They are edited as text. */
export function survivesEditor(markdown: string): boolean {
  try {
    const once = toMarkdown(toDocument(markdown));
    if (once.includes("\\<") && !markdown.includes("\\<")) return false; // HTML would become text
    return substance(once) === substance(markdown) && toMarkdown(toDocument(once)) === once;
  } catch {
    return false;
  }
}
