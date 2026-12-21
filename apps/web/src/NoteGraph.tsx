// SPDX-License-Identifier: AGPL-3.0-only
import type { NoteLinks } from "./api";
import { t } from "./i18n";

const short = (s: string) => (s.length > 18 ? `${s.slice(0, 17)}…` : s);

/** The note in the middle, what it links to and what links here around it. */
export function NoteGraph({ title, links, onOpen }: { title: string; links: NoteLinks; onOpen: (id: string) => void }) {
  const around = new Map<string, { title: string; noteId: string | null }>();
  for (const b of links.backlinks) around.set(b.id, { title: b.title, noteId: b.id });
  for (const o of links.outgoing) around.set(o.noteId ?? `new:${o.title}`, o);
  const nodes = [...around.values()].slice(0, 16);
  if (!nodes.length) return null;
  const at = (i: number) => {
    const a = (i / nodes.length) * 2 * Math.PI - Math.PI / 2;
    return { x: 180 + 125 * Math.cos(a), y: 130 + 95 * Math.sin(a) };
  };
  return (
    <svg viewBox="0 0 360 260" role="group" aria-label={t("Graph of links", "Graph der Verknüpfungen")} style={{ width: "100%", maxWidth: 520 }}>
      {nodes.map((_, i) => <line key={i} x1={180} y1={130} x2={at(i).x} y2={at(i).y} stroke="var(--line)" />)}
      <circle cx={180} cy={130} r={8} fill="currentColor" />
      <text x={180} y={150} textAnchor="middle" fontSize={12} fill="currentColor">{short(title)}</text>
      {nodes.map((n, i) => {
        const { x, y } = at(i);
        const open = n.noteId;
        return (
          <g key={i} role={open ? "button" : undefined} tabIndex={open ? 0 : undefined} style={{ cursor: open ? "pointer" : "default" }} onClick={() => open && onOpen(open)} onKeyDown={(e) => open && e.key === "Enter" && onOpen(open)}>
            <circle cx={x} cy={y} r={6} fill={open ? "currentColor" : "none"} stroke="currentColor" />
            <text x={x} y={y + 18} textAnchor="middle" fontSize={11} fill="currentColor">{short(n.title)}</text>
          </g>
        );
      })}
    </svg>
  );
}
