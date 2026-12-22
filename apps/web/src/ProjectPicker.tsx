// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { Area, Project } from "./api";
import { t } from "./i18n";

/** Choose a project; its area stands behind it in grey, because two areas may have projects of the same name. A native select cannot do that. */
export function ProjectPicker({ label, value, projects, areas, onChange, create }: { label: string; value: string | null; projects: Project[]; areas: Area[]; onChange: (projectId: string | null) => void; /** Offered as the last entry while no project is chosen. */ create?: { label: string; run: () => void } }) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const typed = useRef({ text: "", when: 0 });
  const areaOf = (p?: Project) => areas.find((a) => a.id === p?.areaId)?.name;
  const options: (Project | null)[] = [null, ...projects];
  const last = options.length - (create && !value ? 0 : 1);
  const chosen = projects.find((p) => p.id === value);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [open, at, id]);

  const show = () => {
    setAt(Math.max(0, options.findIndex((p) => (p?.id ?? null) === value)));
    setOpen(true);
  };
  const pick = (i: number) => {
    setOpen(false);
    if (i === options.length) return create?.run();
    const next = options[i]?.id ?? null;
    if (next !== value) onChange(next);
  };
  const onKey = (e: KeyboardEvent) => {
    const move = (to: number) => {
      e.preventDefault();
      if (open) setAt(Math.min(last, Math.max(0, to)));
      else show();
    };
    if (e.key === "ArrowDown") move(at + 1);
    else if (e.key === "ArrowUp") move(at - 1);
    else if (e.key === "Home" && open) move(0);
    else if (e.key === "End" && open) move(last);
    else if (e.key === "Escape" && open) (e.preventDefault(), setOpen(false));
    else if (e.key === "Tab") setOpen(false);
    else if ((e.key === "Enter" || e.key === " ") && open) (e.preventDefault(), pick(at));
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
      const now = Date.now();
      typed.current = { text: now - typed.current.when < 700 ? typed.current.text + e.key.toLowerCase() : e.key.toLowerCase(), when: now };
      const hit = options.findIndex((p) => p?.name.toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) (setAt(hit), setOpen(true));
    }
  };

  return (
    <div className="picker" ref={root}>
      <button type="button" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open ? `${id}-${at}` : undefined} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}>
        <span className="name">{chosen?.name ?? t("No project", "Kein Projekt")}{areaOf(chosen) && <span className="area">{areaOf(chosen)}</span>}</span>
        <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
      </button>
      {open && (
        <div className="list" role="listbox" id={`${id}-list`} aria-label={label}>
          {options.map((p, i) => (
            <div key={p?.id ?? "none"} id={`${id}-${i}`} role="option" aria-selected={(p?.id ?? null) === value} className={i === at ? "at" : undefined} onPointerMove={() => setAt(i)} onClick={() => pick(i)}>
              {p ? p.name : t("No project", "Kein Projekt")}
              {p && areaOf(p) && <span className="area">{areaOf(p)}</span>}
            </div>
          ))}
          {create && !value && (
            <div id={`${id}-${options.length}`} role="option" aria-selected={false} className={options.length === at ? "at new" : "new"} onPointerMove={() => setAt(options.length)} onClick={() => pick(options.length)}>{create.label}</div>
          )}
        </div>
      )}
    </div>
  );
}
