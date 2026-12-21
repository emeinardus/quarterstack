// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react";
import { parseMarkdown, type Inline } from "./markdown";

function inline(nodes: Inline[]): ReactNode {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text": return n.v;
      case "code": return <code key={i} className="mono">{n.v}</code>;
      case "strong": return <strong key={i}>{inline(n.c)}</strong>;
      case "em": return <em key={i}>{inline(n.c)}</em>;
      case "link": return <a key={i} href={n.href} target="_blank" rel="noopener noreferrer nofollow">{inline(n.c)}</a>;
    }
  });
}

/** Renders note Markdown without ever inserting HTML. */
export function Markdown({ source }: { source: string }) {
  const blocks = parseMarkdown(source);
  if (blocks.length === 0) return <p className="muted">Noch nichts geschrieben.</p>;
  return (
    <div className="md">
      {blocks.map((b, i) => {
        switch (b.t) {
          case "h": {
            const Tag = `h${Math.min(b.level + 1, 6)}` as "h2";
            return <Tag key={i}>{inline(b.c)}</Tag>;
          }
          case "p": return <p key={i}>{inline(b.c)}</p>;
          case "quote": return <blockquote key={i}>{inline(b.c)}</blockquote>;
          case "code": return <pre key={i} className="code">{b.v}</pre>;
          case "hr": return <hr key={i} />;
          case "ul": return <ul key={i}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ul>;
          case "ol": return <ol key={i}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ol>;
        }
      })}
    </div>
  );
}
