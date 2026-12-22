// SPDX-License-Identifier: AGPL-3.0-only
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { t } from "./i18n";
import { noteExtensions, toDocument, toMarkdown } from "./noteMarkdown";

/** The text of a note as it looks, with a toolbar. Reads and writes Markdown. Loaded only when a note is open. */
export default function NoteBody({ value, titles, onChange, onFollow }: { value: string; titles: string[]; onChange: (markdown: string) => void; onFollow: (title: string) => void }) {
  const callbacks = useRef({ onChange, onFollow });
  callbacks.current = { onChange, onFollow };
  /** What this editor wrote last: a value that comes back the same must not move the cursor. */
  const written = useRef(value);
  const editor = useEditor({
    extensions: [...noteExtensions, Placeholder.configure({ placeholder: t("Write here … [[Title]] links another note, #word makes a tag.", "Hier schreiben … [[Titel]] verlinkt eine andere Notiz, #wort wird ein Tag.") })],
    content: toDocument(value),
    editorProps: {
      attributes: { class: "md prose", role: "textbox", "aria-multiline": "true", "aria-label": t("Content", "Inhalt") },
      handleClick: (_view, _pos, event) => {
        const el = event.target as HTMLElement;
        const note = el.closest?.("[data-wikilink]")?.getAttribute("data-wikilink");
        if (note) {
          callbacks.current.onFollow(note);
          return true;
        }
        const href = el.closest?.("a[href]")?.getAttribute("href");
        if (href && (event.ctrlKey || event.metaKey) && /^(https?:|mailto:)/i.test(href)) {
          window.open(href, "_blank", "noopener,noreferrer");
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: e }) => {
      written.current = toMarkdown(e.getJSON());
      callbacks.current.onChange(written.current);
    },
  });

  useEffect(() => {
    if (!editor || value === written.current) return;
    written.current = value;
    editor.commands.setContent(toDocument(value), { emitUpdate: false });
  }, [editor, value]);

  if (!editor) return null;
  return (
    <div className="notebody">
      <Toolbar editor={editor} titles={titles} />
      <EditorContent editor={editor} />
    </div>
  );
}

const ICONS: Record<string, ReactNode> = {
  bullet: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  ordered: <path d="M10 6h10M10 12h10M10 18h10M4 4.5 5.5 4v4M4 11.2c.5-1 2.4-.8 2.2.4-.1.7-2.2 2-2.2 2h2.4M4 16.3h2l-1.1 1.4c1.5 0 1.6 2 .2 2.1-.5 0-.9-.1-1.2-.4" />,
  task: <path d="M4 5h5v5H4zM4 15h5v5H4zM5.3 7.4l.9.9L8 6.4M13 7.5h7M13 17.5h7" />,
  quote: <path d="M5 5v14M10 7h9M10 12h9M10 17h6" />,
  codeblock: <path d="m8 7-5 5 5 5M16 7l5 5-5 5" />,
  link: <path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1-1" />,
  note: <path d="M7 4H4v16h3M17 4h3v16h-3M9 9h6M9 12h6M9 15h4" />,
  table: <path d="M4 5h16v14H4zM4 10h16M4 14.500h16M10 5v14" />,
  rule: <path d="M4 12h16" />,
  undo: <path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3" />,
  redo: <path d="m16 5 4 4-4 4M20 9H10a5 5 0 0 0 0 10h3" />,
};
const Icon = ({ name }: { name: string }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>;

function Toolbar({ editor, titles }: { editor: Editor; titles: string[] }) {
  const [asking, setAsking] = useState<"link" | "note" | null>(null);
  const [text, setText] = useState("");
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h1: e.isActive("heading", { level: 1 }), h2: e.isActive("heading", { level: 2 }), h3: e.isActive("heading", { level: 3 }),
      bold: e.isActive("bold"), italic: e.isActive("italic"), strike: e.isActive("strike"), code: e.isActive("code"),
      bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"), task: e.isActive("taskList"), quote: e.isActive("blockquote"),
      codeblock: e.isActive("codeBlock"), link: e.isActive("link"), table: e.isActive("table"), undo: e.can().undo(), redo: e.can().redo(),
    }),
  });
  const run = () => editor.chain().focus();
  // Pressing a button must not take the selection away from the text.
  const button = (label: string, face: ReactNode, action: () => void, pressed?: boolean, disabled?: boolean) => (
    <button key={label} type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={action}>{face}</button>
  );

  function insert(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    const value = text.trim();
    if (asking === "note" && value) run().insertContent([{ type: "wikilink", attrs: { title: value.replace(/[[\]|]/g, " ").trim(), label: null } }, { type: "text", text: " " }]).run();
    if (asking === "link") {
      const href = !value || /^(https?:|mailto:)/i.test(value) ? value : `https://${value}`;
      if (!href) run().extendMarkRange("link").unsetLink().run();
      else if (editor.state.selection.empty && !on.link) run().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
      else run().extendMarkRange("link").setLink({ href }).run();
    }
    setAsking(null);
    setText("");
  }
  const ask = (what: "link" | "note") => {
    setText(what === "link" ? ((editor.getAttributes("link").href as string | undefined) ?? "") : "");
    setAsking(asking === what ? null : what);
  };

  return (
    <div className="notebar">
      <div className="tools" role="toolbar" aria-label={t("Formatting", "Formatierung")}>
        {button(t("Heading 1", "Überschrift 1"), "H1", () => run().toggleHeading({ level: 1 }).run(), on.h1)}
        {button(t("Heading 2", "Überschrift 2"), "H2", () => run().toggleHeading({ level: 2 }).run(), on.h2)}
        {button(t("Heading 3", "Überschrift 3"), "H3", () => run().toggleHeading({ level: 3 }).run(), on.h3)}
        <span className="sep" />
        {button(t("Bold", "Fett"), <b>B</b>, () => run().toggleBold().run(), on.bold)}
        {button(t("Italic", "Kursiv"), <i>I</i>, () => run().toggleItalic().run(), on.italic)}
        {button(t("Strikethrough", "Durchgestrichen"), <s>S</s>, () => run().toggleStrike().run(), on.strike)}
        {button(t("Code", "Code"), <span className="mono">{"<>"}</span>, () => run().toggleCode().run(), on.code)}
        <span className="sep" />
        {button(t("Bullet list", "Aufzählung"), <Icon name="bullet" />, () => run().toggleBulletList().run(), on.bullet)}
        {button(t("Numbered list", "Nummerierte Liste"), <Icon name="ordered" />, () => run().toggleOrderedList().run(), on.ordered)}
        {button(t("Checklist", "Checkliste"), <Icon name="task" />, () => run().toggleTaskList().run(), on.task)}
        {button(t("Quote", "Zitat"), <Icon name="quote" />, () => run().toggleBlockquote().run(), on.quote)}
        {button(t("Code block", "Codeblock"), <Icon name="codeblock" />, () => run().toggleCodeBlock().run(), on.codeblock)}
        <span className="sep" />
        {button(t("Link to a page", "Link zu einer Seite"), <Icon name="link" />, () => ask("link"), on.link || asking === "link")}
        {button(t("Link to a note", "Link zu einer Notiz"), <Icon name="note" />, () => ask("note"), asking === "note")}
        {button(t("Table", "Tabelle"), <Icon name="table" />, () => (on.table ? run().deleteTable().run() : run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()), on.table)}
        {button(t("Line", "Trennlinie"), <Icon name="rule" />, () => run().setHorizontalRule().run())}
        <span className="sep" />
        {button(t("Undo", "Rückgängig"), <Icon name="undo" />, () => run().undo().run(), undefined, !on.undo)}
        {button(t("Redo", "Wiederholen"), <Icon name="redo" />, () => run().redo().run(), undefined, !on.redo)}
      </div>
      {on.table && (
        <div className="tools small" role="toolbar" aria-label={t("Table", "Tabelle")}>
          {button(t("Add row", "Zeile dazu"), t("+ row", "+ Zeile"), () => run().addRowAfter().run())}
          {button(t("Delete row", "Zeile löschen"), t("− row", "− Zeile"), () => run().deleteRow().run())}
          {button(t("Add column", "Spalte dazu"), t("+ column", "+ Spalte"), () => run().addColumnAfter().run())}
          {button(t("Delete column", "Spalte löschen"), t("− column", "− Spalte"), () => run().deleteColumn().run())}
        </div>
      )}
      {asking && (
        // No form element: the note around it is one already.
        <div className="row asking" onKeyDown={(e) => { if (e.key === "Enter") insert(e as unknown as FormEvent); if (e.key === "Escape") setAsking(null); }}>
          <input autoFocus aria-label={asking === "link" ? t("Address", "Adresse") : t("Title of the note", "Titel der Notiz")} placeholder={asking === "link" ? "https://" : t("Title of the note", "Titel der Notiz")} list={asking === "note" ? "note-titles" : undefined} value={text} onChange={(e) => setText(e.target.value)} />
          <datalist id="note-titles">{titles.map((x) => <option key={x} value={x} />)}</datalist>
          <button type="button" className="btn pri" onClick={insert}>{asking === "link" && !text.trim() && on.link ? t("Remove link", "Link entfernen") : t("Insert", "Einfügen")}</button>
        </div>
      )}
    </div>
  );
}
