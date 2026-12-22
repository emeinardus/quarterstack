// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState, type FormEvent } from "react";
import { api, errorText, type Page, type Project } from "./api";
import { t } from "./i18n";
import { dataOwner, queue } from "./offline";

/** What the phone's share sheet hands over (Web Share Target: ?title=&text=&url=) as one inbox text. */
export function sharedText(search: string): string {
  const p = new URLSearchParams(search);
  const parts = ["title", "text", "url"].map((k) => p.get(k)?.trim() ?? "").filter(Boolean);
  // Some apps put the address into the text as well; say it only once.
  return parts.filter((part, i) => parts.findIndex((o) => o === part) === i).join("\n");
}

type Kind = "thought" | "task" | "note";
/** The choice in the project list that asks for a name instead. */
const NEW_PROJECT = "new";

/** The "+" button: capture a thought, a task or a note in a few seconds. */
export function Capture({ apiUrl }: { apiUrl: string }) {
  const [kind, setKind] = useState<Kind>(() => (new URLSearchParams(location.search).get("kind") === "task" ? "task" : "thought"));
  const [projects, setProjects] = useState<Project[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [thought, setThought] = useState(() => sharedText(location.search));
  const [projectId, setProjectId] = useState("");
  const [due, setDue] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newProject, setNewProject] = useState("");

  useEffect(() => {
    api<Page<Project>>(apiUrl, "/v1/projects?status=active,planned,paused&limit=200")
      .then((p) => {
        setProjects(p.items);
        setProjectId(p.items[0]?.id ?? NEW_PROJECT);
      })
      .catch((e) => setError(errorText(e)));
  }, [apiUrl]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(null);
    let target = projectId;
    if (kind !== "thought" && projectId === NEW_PROJECT) {
      // The project comes first and needs the server: a task cannot be kept for a project that does not exist yet.
      try {
        const made = await api<Project>(apiUrl, "/v1/projects", { method: "POST", json: { name: newProject.trim(), status: "active" } });
        setProjects((list) => [made, ...list]);
        setProjectId(made.id);
        setNewProject("");
        target = made.id;
      } catch (err) {
        setError(err instanceof TypeError ? t("A new project needs a connection. Choose an existing one, or save this as a thought.", "Ein neues Projekt braucht eine Verbindung. Wähle ein vorhandenes oder speichere das als Gedanke.") : errorText(err));
        return;
      }
    }
    const request =
      kind === "thought" ? { path: "/v1/inbox", json: { text: thought } }
      : kind === "task" ? { path: "/v1/tasks", json: { projectId: target, title, dueDate: due || null } }
      : { path: "/v1/notes", json: { title, body, projectId: target || null } };
    try {
      let later = false;
      try {
        await api(apiUrl, request.path, { method: "POST", json: request.json });
      } catch (err) {
        // fetch throws a TypeError when the server cannot be reached at all.
        if (!(err instanceof TypeError)) throw err;
        await queue({ userId: dataOwner(), ...request });
        later = true;
      }
      setSaved(later ? t("Offline: kept on this device and sent later.", "Offline: auf diesem Gerät gemerkt, wird später gesendet.") : kind === "thought" ? t("Saved to the inbox.", "In der Inbox gespeichert.") : kind === "task" ? t("Task saved.", "Aufgabe gespeichert.") : t("Note saved.", "Notiz gespeichert."));
      setThought("");
      setTitle("");
      setBody("");
      setDue("");
    } catch (err) {
      setError(errorText(err));
    }
  }

  const needsProject = kind === "task";
  const naming = kind !== "thought" && projectId === NEW_PROJECT;
  const ready = kind === "thought" ? Boolean(thought.trim()) : Boolean(title.trim()) && (!needsProject || Boolean(projectId)) && (!naming || Boolean(newProject.trim()));
  return (
    <form className="stack" onSubmit={submit}>
      <h1>{t("Capture", "Erfassen")}</h1>
      <div className="row" role="group" aria-label={t("Kind", "Art")}>
        <button type="button" className={kind === "thought" ? "btn pri" : "btn"} onClick={() => setKind("thought")}>{t("Thought", "Gedanke")}</button>
        <button type="button" className={kind === "task" ? "btn pri" : "btn"} onClick={() => setKind("task")}>{t("Task", "Aufgabe")}</button>
        <button type="button" className={kind === "note" ? "btn pri" : "btn"} onClick={() => setKind("note")}>{t("Note", "Notiz")}</button>
      </div>
      {kind === "thought" ? (
        <textarea aria-label={t("Thought, link or snippet", "Gedanke, Link oder Schnipsel")} rows={5} placeholder={t("Thought, link or snippet – you can sort it later.", "Gedanke, Link oder Schnipsel – sortieren kannst du später.")} value={thought} onChange={(e) => setThought(e.target.value)} autoFocus />
      ) : (
        <input aria-label={t("Title", "Titel")} placeholder={kind === "task" ? t("What needs doing?", "Was ist zu tun?") : t("Title of the note", "Titel der Notiz")} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      )}
      {kind === "note" && <textarea aria-label={t("Content (Markdown)", "Inhalt (Markdown)")} className="mono body" rows={6} placeholder={t("Content (Markdown), optional", "Inhalt (Markdown), optional")} value={body} onChange={(e) => setBody(e.target.value)} />}
      {kind !== "thought" && (
        <select aria-label={t("Project", "Projekt")} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {!needsProject && <option value="">{t("No project", "Ohne Projekt")}</option>}
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          <option value={NEW_PROJECT}>{t("New project …", "Neues Projekt …")}</option>
        </select>
      )}
      {kind === "task" && <input aria-label={t("Due on", "Fällig am")} type="date" value={due} onChange={(e) => setDue(e.target.value)} />}
      {naming && <input aria-label={t("Name of the new project", "Name des neuen Projekts")} placeholder={t("Name of the new project", "Name des neuen Projekts")} value={newProject} onChange={(e) => setNewProject(e.target.value)} />}
      {error && <div className="error" role="alert">{error}</div>}
      {saved && <div role="status" className="chip ok" style={{ alignSelf: "flex-start" }}>{saved}</div>}
      <button className="btn pri" type="submit" disabled={!ready}>{t("Save", "Speichern")}</button>
    </form>
  );
}
