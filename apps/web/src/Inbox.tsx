// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorText, type InboxItem, type Note, type Project } from "./api";
import { locale, t } from "./i18n";

const KIND: Record<InboxItem["kind"], string> = { thought: t("Thought", "Gedanke"), link: "Link", snippet: t("Snippet", "Schnipsel") };
const DONE: Record<NonNullable<InboxItem["handledAs"]>, string> = { note: t("became a note", "wurde Notiz"), task: t("became a task", "wurde Aufgabe"), bookmark: t("became a bookmark", "wurde Lesezeichen"), archived: t("archived", "archiviert") };

/** Capture first, sort later: everything that arrives lands here and becomes a note, a task or a bookmark. */
export function Inbox({ apiUrl, projects, onChanged, onOpenNote }: { apiUrl: string; projects: Project[]; onChanged: () => Promise<void>; onOpenNote: (id: string) => void }) {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [text, setText] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [taskFor, setTaskFor] = useState<{ id: string; projectId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await api<{ items: InboxItem[] }>(apiUrl, `/v1/inbox?limit=100${showDone ? "&handled=true" : ""}`);
    setItems(r.items);
  }, [apiUrl, showDone]);

  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
  }, [load]);

  /** Runs one action, then refreshes this list and the counters around it. */
  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      setTaskFor(null);
      await Promise.all([load(), onChanged()]);
    } catch (e) {
      setError(errorText(e));
    }
  }

  function capture(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await api(apiUrl, "/v1/inbox", { method: "POST", json: { text } });
      setText("");
    });
  }

  const post = (item: InboxItem, what: string, json?: unknown) => api(apiUrl, `/v1/inbox/${item.id}/${what}`, { method: "POST", json });

  return (
    <div className="stack">
      <form className="stack" onSubmit={capture}>
        <textarea aria-label={t("New entry", t("New entry", "Neuer Eintrag"))} rows={3} placeholder={t("Thought, link or snippet – you can sort it later.", t("Thought, link or snippet – you can sort it later.", "Gedanke, Link oder Schnipsel – sortieren kannst du später."))} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn pri" type="submit" disabled={!text.trim()} style={{ alignSelf: "flex-start" }}>{t("Capture", t("Capture", "Erfassen"))}</button>
      </form>
      {error && <div className="error" role="alert">{error}</div>}

      <label className="row small muted" style={{ gap: 8 }}>
        <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
        {t("Show entries already sorted", "Bereits sortierte Einträge anzeigen")}
      </label>

      <div className="card">
        {items.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{showDone ? t("Nothing sorted yet.", "Noch nichts sortiert.") : t("The inbox is empty.", "Die Inbox ist leer.")}</p>}
        {items.map((it) => (
          <div key={it.id} className="item">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="chip">{KIND[it.kind]}</span>
              <span className="small muted">{new Date(it.createdAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}</span>
            </div>
            <div className="text">{it.text}</div>
            {it.url && it.url !== it.text && <a className="small" href={it.url} target="_blank" rel="noopener noreferrer nofollow">{it.url}</a>}
            {it.handledAs ? (
              <span className="small muted">
                {DONE[it.handledAs]}
                {it.handledAs === "note" && it.targetId && <> · <a href={`/knowledge?note=${it.targetId}`} onClick={(e) => (e.preventDefault(), onOpenNote(it.targetId!))}>{t("open", t("open", "öffnen"))}</a></>}
              </span>
            ) : taskFor?.id === it.id ? (
              <div className="row">
                <select aria-label={t("Project for the task", t("Project for the task", "Projekt für die Aufgabe"))} value={taskFor.projectId} onChange={(e) => setTaskFor({ id: it.id, projectId: e.target.value })} style={{ flex: 1, minWidth: 160 }}>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <button className="btn pri" type="button" disabled={!taskFor.projectId} onClick={() => run(() => post(it, "task", { projectId: taskFor.projectId }))}>{t("Create task", t("Create task", "Aufgabe anlegen"))}</button>
                <button className="btn" type="button" onClick={() => setTaskFor(null)}>{t("Cancel", t("Cancel", "Abbrechen"))}</button>
              </div>
            ) : (
              <div className="row">
                <button className="btn" type="button" onClick={() => run(async () => { const n = (await post(it, "note")) as Note; onOpenNote(n.id); })}>{t("Note", t("Note", "Notiz"))}</button>
                <button className="btn" type="button" disabled={projects.length === 0} title={projects.length === 0 ? t("Create a project first", "Lege zuerst ein Projekt an") : undefined} onClick={() => setTaskFor({ id: it.id, projectId: projects[0]!.id })}>{t("Task", t("Task", "Aufgabe"))}</button>
                {it.url && <button className="btn" type="button" onClick={() => run(() => post(it, "bookmark"))}>{t("Bookmark", t("Bookmark", "Lesezeichen"))}</button>}
                <button className="btn" type="button" onClick={() => run(() => post(it, "archive"))}>{t("Archive", t("Archive", "Archivieren"))}</button>
                <button className="btn" type="button" onClick={() => window.confirm(t("Delete this entry?", "Eintrag löschen?")) && run(() => api(apiUrl, `/v1/inbox/${it.id}`, { method: "DELETE" }))}>{t("Delete", t("Delete", "Löschen"))}</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
