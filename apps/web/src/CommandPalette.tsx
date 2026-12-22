// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { api, type SearchHit, type Snippet } from "./api";
import { copyText } from "./browser";
import { t } from "./i18n";
import { COMMANDS, hitHref, matchCommands, type Command } from "./palette";

/** ⌘K / Ctrl+K: jump to a page, start an action or find something of yours. */
export function CommandPalette({ apiUrl, open, onClose }: { apiUrl: string; open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      setQuery("");
      setActive(0);
      el.showModal();
      api<{ items: Snippet[] }>(apiUrl, "/v1/snippets").then((r) => setSnippets(r.items), () => undefined);
    } else if (!open && el.open) el.close();
  }, [open, apiUrl]);

  useEffect(() => {
    if (!query.trim()) return setHits([]);
    let current = true;
    const timer = setTimeout(() => {
      api<{ items: SearchHit[] }>(apiUrl, `/v1/search?limit=8&q=${encodeURIComponent(query)}`).then((r) => current && setHits(r.items), () => undefined);
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, apiUrl]);

  const items: Command[] = [
    ...(query.trim() ? matchCommands(query) : COMMANDS),
    ...(query.trim() ? matchCommands(query, snippets.map((s) => ({ label: s.title, hint: t("Copy snippet", "Snippet kopieren"), href: "/snippets", copy: s.command }))) : []),
    ...(query.trim() ? hits.map((h) => ({ label: h.title, hint: t("Result", "Treffer"), href: hitHref(h) })) : []),
  ];
  const selected = Math.min(active, items.length - 1);

  function keys(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive(items.length ? (selected + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length : 0);
    } else if (e.key === "Enter" && items[selected]) {
      e.preventDefault();
      pick(items[selected]);
    }
  }

  function pick(c: Command) {
    if (!c.copy) return location.assign(c.href);
    copyText(c.copy).then(onClose, () => location.assign(c.href));
  }

  return (
    <dialog ref={dialog} className="palette" aria-label={t("Search and commands", "Suchen und Befehle")} onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}>
      <input autoFocus type="search" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={items[selected] ? `pal-${selected}` : undefined} placeholder={t("Search or jump to …", "Suchen oder springen …")} value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={keys} />
      <div id="palette-list" role="listbox">
        {items.map((c, i) => (
          <a key={`${c.href}-${i}`} id={`pal-${i}`} role="option" aria-selected={i === selected} href={c.href} onMouseMove={() => setActive(i)} onClick={(e) => c.copy && (e.preventDefault(), pick(c))}>
            <span>{c.label}</span>
            <span className="small muted">{c.hint}</span>
          </a>
        ))}
        {items.length === 0 && <p className="muted">{t("Nothing found.", "Nichts gefunden.")}</p>}
      </div>
    </dialog>
  );
}
