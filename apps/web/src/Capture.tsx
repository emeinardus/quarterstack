// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState, type FormEvent } from "react";
import { api, errorText, type Page, type Project } from "./api";

/** The "+" button: capture a task or a note in a few seconds. */
export function Capture({ apiUrl }: { apiUrl: string }) {
  const [kind, setKind] = useState<"task" | "note">("task");
  const [projects, setProjects] = useState<Project[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [projectId, setProjectId] = useState("");
  const [due, setDue] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Page<Project>>(apiUrl, "/v1/projects?status=active,planned,paused&limit=200")
      .then((p) => {
        setProjects(p.items);
        setProjectId(p.items[0]?.id ?? "");
      })
      .catch((e) => setError(errorText(e)));
  }, [apiUrl]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(null);
    try {
      if (kind === "task") await api(apiUrl, "/v1/tasks", { method: "POST", json: { projectId, title, dueDate: due || null } });
      else await api(apiUrl, "/v1/notes", { method: "POST", json: { title, body, projectId: projectId || null } });
      setSaved(kind === "task" ? "Aufgabe gespeichert." : "Notiz gespeichert.");
      setTitle("");
      setBody("");
      setDue("");
    } catch (err) {
      setError(errorText(err));
    }
  }

  const needsProject = kind === "task";
  return (
    <form className="stack" onSubmit={submit}>
      <h1>Erfassen</h1>
      <div className="row" role="group" aria-label="Art">
        <button type="button" className={kind === "task" ? "btn pri" : "btn"} onClick={() => setKind("task")}>Aufgabe</button>
        <button type="button" className={kind === "note" ? "btn pri" : "btn"} onClick={() => setKind("note")}>Notiz</button>
      </div>
      <input aria-label="Titel" placeholder={kind === "task" ? "Was ist zu tun?" : "Titel der Notiz"} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      {kind === "note" && <textarea aria-label="Inhalt (Markdown)" className="mono body" rows={6} placeholder="Inhalt (Markdown), optional" value={body} onChange={(e) => setBody(e.target.value)} />}
      <select aria-label="Projekt" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
        {!needsProject && <option value="">Ohne Projekt</option>}
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {kind === "task" && <input aria-label="Fällig am" type="date" value={due} onChange={(e) => setDue(e.target.value)} />}
      {needsProject && projects.length === 0 && <p className="muted">Aufgaben gehören zu einem Projekt. <a href="/projects">Projekt anlegen</a></p>}
      {error && <div className="error" role="alert">{error}</div>}
      {saved && <div role="status" className="chip ok" style={{ alignSelf: "flex-start" }}>{saved}</div>}
      <button className="btn pri" type="submit" disabled={!title.trim() || (needsProject && !projectId)}>Speichern</button>
    </form>
  );
}
