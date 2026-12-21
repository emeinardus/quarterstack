// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Markdown } from "./Markdown";
import { api, errorText, type Note, type Page, type Project, type SearchHit } from "./api";

const KIND: Record<SearchHit["kind"], string> = { project: "Projekt", task: "Aufgabe", note: "Notiz" };

/** "Wissen": Markdown notes, plus one search over projects, tasks and notes. */
export function Knowledge({ apiUrl }: { apiUrl: string }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(location.search).get("note"));
  const [title, setTitle] = useState("");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [n, p] = await Promise.all([api<Page<Note>>(apiUrl, "/v1/notes?limit=100"), api<Page<Project>>(apiUrl, "/v1/projects?status=active,planned,paused&limit=200")]);
    setNotes(n.items);
    setProjects(p.items);
  }, [apiUrl]);

  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
  }, [load]);

  // Search as you type; the last request wins.
  useEffect(() => {
    if (!q.trim()) return setHits(null);
    let current = true;
    const timer = setTimeout(() => {
      api<{ items: SearchHit[] }>(apiUrl, `/v1/search?q=${encodeURIComponent(q)}`)
        .then((r) => current && setHits(r.items))
        .catch((e) => current && setError(errorText(e)));
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, apiUrl]);

  const open = (id: string | null) => {
    setOpenId(id);
    history.replaceState(null, "", id ? `/knowledge?note=${id}` : "/knowledge");
  };

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const n = await api<Note>(apiUrl, "/v1/notes", { method: "POST", json: { title } });
      setTitle("");
      await load();
      open(n.id);
    } catch (err) {
      setError(errorText(err));
    }
  }

  const current = notes.find((n) => n.id === openId) ?? null;

  return (
    <div className="stack">
      <h1>Wissen</h1>
      <input type="search" aria-label="Alles durchsuchen" placeholder="Projekte, Aufgaben und Notizen durchsuchen …" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <div className="error" role="alert">{error}</div>}

      {hits && (
        <div className="card" role="region" aria-label="Suchergebnisse">
          {hits.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>Nichts gefunden.</p>}
          {hits.map((h) => (
            <a
              key={`${h.kind}-${h.id}`}
              className="hit"
              href={h.kind === "note" ? `/knowledge?note=${h.id}` : h.kind === "project" ? "/projects" : "/"}
              onClick={(e) => {
                if (h.kind !== "note") return;
                e.preventDefault();
                setQ("");
                open(h.id);
              }}
            >
              <span className="row"><span className="chip">{KIND[h.kind]}</span><span>{h.title}</span></span>
              {h.snippet && <span className="small muted">{h.snippet}</span>}
            </a>
          ))}
        </div>
      )}

      <div className="split">
        <div className={`stack${current ? " hide-narrow" : ""}`}>
          <form className="row" onSubmit={create}>
            <input aria-label="Neue Notiz" placeholder="Neue Notiz …" value={title} onChange={(e) => setTitle(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
            <button className="btn pri" type="submit" disabled={!title.trim()}>Anlegen</button>
          </form>
          <div className="card">
            {notes.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>Noch keine Notizen.</p>}
            {notes.map((n) => (
              <button key={n.id} type="button" className="note-item" aria-current={n.id === openId ? "true" : undefined} onClick={() => open(n.id)}>
                <span>{n.title}</span>
                <span className="small muted">{projects.find((p) => p.id === n.projectId)?.name ?? "ohne Projekt"} · {new Date(n.updatedAt).toLocaleDateString("de-DE")}</span>
              </button>
            ))}
          </div>
        </div>

        {current && (
          <NoteEditor
            key={current.id}
            apiUrl={apiUrl}
            note={current}
            projects={projects}
            onClose={() => open(null)}
            onChanged={load}
            onDeleted={async () => {
              open(null);
              await load();
            }}
          />
        )}
      </div>
    </div>
  );
}

function NoteEditor({ apiUrl, note, projects, onClose, onChanged, onDeleted }: {
  apiUrl: string; note: Note; projects: Project[]; onClose: () => void; onChanged: () => Promise<void>; onDeleted: () => Promise<void>;
}) {
  const [draft, setDraft] = useState({ title: note.title, body: note.body, projectId: note.projectId ?? "" });
  const [preview, setPreview] = useState(false);
  const [state, setState] = useState<"saved" | "saving" | "error">("saved");
  const [error, setError] = useState<string | null>(null);
  const dirty = draft.title !== note.title || draft.body !== note.body || draft.projectId !== (note.projectId ?? "");

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save(e?: FormEvent) {
    e?.preventDefault();
    setState("saving");
    setError(null);
    try {
      await api(apiUrl, `/v1/notes/${note.id}`, { method: "PATCH", json: { title: draft.title, body: draft.body, projectId: draft.projectId || null } });
      await onChanged();
      setState("saved");
    } catch (err) {
      setError(errorText(err));
      setState("error");
    }
  }

  async function remove() {
    if (!window.confirm("Notiz löschen?")) return;
    try {
      await api(apiUrl, `/v1/notes/${note.id}`, { method: "DELETE" });
      await onDeleted();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <form className="stack card editor" onSubmit={save} onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "s" && (e.preventDefault(), save())}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button type="button" className="btn show-narrow" onClick={onClose}>← Zurück</button>
        <span className="small muted" role="status">{state === "saving" ? "Speichert …" : dirty ? "Nicht gespeichert" : "Gespeichert"}</span>
      </div>
      <input aria-label="Titel" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
      <select aria-label="Projekt" value={draft.projectId} onChange={(e) => setDraft({ ...draft, projectId: e.target.value })}>
        <option value="">Ohne Projekt</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <div className="row" role="group" aria-label="Ansicht">
        <button type="button" className={preview ? "btn" : "btn pri"} onClick={() => setPreview(false)}>Schreiben</button>
        <button type="button" className={preview ? "btn pri" : "btn"} onClick={() => setPreview(true)}>Vorschau</button>
      </div>
      {preview ? <Markdown source={draft.body} /> : <textarea className="mono body" aria-label="Inhalt (Markdown)" rows={14} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} placeholder="Markdown: # Überschrift, **fett**, - Liste, `code`" />}
      {error && <div className="error" role="alert">{error}</div>}
      <div className="row">
        <button className="btn pri" type="submit" disabled={!dirty || !draft.title.trim() || state === "saving"}>Speichern</button>
        <button className="btn" type="button" onClick={remove}>Löschen</button>
      </div>
    </form>
  );
}
