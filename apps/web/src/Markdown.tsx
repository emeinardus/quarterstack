// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react";
import { parseMarkdown, type Inline } from "./markdown";
import { t } from "./i18n";

export interface MarkdownActions {
  /** Called when a [[link]] is clicked. Without it the link is an ordinary address. */
  onWikilink?: (title: string) => void;
  /** Called when a #tag is clicked. */
  onTag?: (tag: string) => void;
}

function inline(nodes: Inline[], a: MarkdownActions): ReactNode {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text": return n.v;
      case "code": return <code key={i} className="mono">{n.v}</code>;
      case "strong": return <strong key={i}>{inline(n.c, a)}</strong>;
      case "em": return <em key={i}>{inline(n.c, a)}</em>;
      case "wikilink": return <a key={i} className="wikilink" href={`/knowledge?title=${encodeURIComponent(n.title)}`} onClick={(e) => a.onWikilink && (e.preventDefault(), a.onWikilink(n.title))}>{n.label}</a>;
      case "tag": return <a key={i} className="tag" href={`/knowledge?tag=${encodeURIComponent(n.tag)}`} onClick={(e) => a.onTag && (e.preventDefault(), a.onTag(n.tag))}>#{n.tag}</a>;
      case "link": return <a key={i} href={n.href} target="_blank" rel="noopener noreferrer nofollow">{inline(n.c, a)}</a>;
    }
  });
}

/** Renders note Markdown without ever inserting HTML. */
export function Markdown({ source, ...actions }: { source: string } & MarkdownActions) {
  const blocks = parseMarkdown(source);
  if (blocks.length === 0) return <p className="muted">{t("Nothing written yet.", t("Nothing written yet.", "Noch nichts geschrieben."))}</p>;
  return (
    <div className="md">
      {blocks.map((b, i) => {
        switch (b.t) {
          case "h": {
            const Tag = `h${Math.min(b.level + 1, 6)}` as "h2";
            return <Tag key={i}>{inline(b.c, actions)}</Tag>;
          }
          case "p": return <p key={i}>{inline(b.c, actions)}</p>;
          case "quote": return <blockquote key={i}>{inline(b.c, actions)}</blockquote>;
          case "code": return <pre key={i} className="code">{b.v}</pre>;
          case "hr": return <hr key={i} />;
          case "ul": return <ul key={i}>{b.items.map((it, j) => <li key={j}>{inline(it, actions)}</li>)}</ul>;
          case "ol": return <ol key={i}>{b.items.map((it, j) => <li key={j}>{inline(it, actions)}</li>)}</ol>;
        }
      })}
    </div>
  );
}
