// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorText, formatDate, localToday, type Page, type Project, type Task } from "./api";
import { BUCKETS, bucketOf } from "./buckets";

const PRIORITY: Record<Task["priority"], string> = { low: "Niedrig", medium: "Mittel", high: "Hoch" };
const STATUS: Record<Task["status"], string> = { open: "Offen", in_progress: "In Arbeit", done: "Erledigt" };

/** "Heute": open tasks grouped by due date. Tasks belong to a project, so at least one project is needed. */
export function Tasks({ apiUrl }: { apiUrl: string }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [done, setDone] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [showDone, setShowDone] = useState(false);
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState("");
  const [due, setDue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const today = localToday();

  const load = useCallback(async () => {
    const [t, p, d] = await Promise.all([
      api<Page<Task>>(apiUrl, "/v1/tasks?status=open,in_progress&limit=200"),
      api<Page<Project>>(apiUrl, "/v1/projects?status=active,planned,paused&limit=200"),
      showDone ? api<Page<Task>>(apiUrl, "/v1/tasks?status=done&limit=30") : Promise.resolve({ items: [] as Task[], nextCursor: null }),
    ]);
    setTasks(t.items);
    setProjects(p.items);
    setDone(d.items);
    setProjectId((cur) => (p.items.some((x) => x.id === cur) ? cur : (p.items[0]?.id ?? "")));
    setLoaded(true);
  }, [apiUrl, showDone]);

  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  const create = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api(apiUrl, "/v1/tasks", { method: "POST", json: { projectId, title, dueDate: due || null } });
      setTitle("");
      setDue("");
    });
  };

  const patch = (id: string, json: Partial<Task>) => run(() => api(apiUrl, `/v1/tasks/${id}`, { method: "PATCH", json }));
  const remove = (id: string) => run(() => api(apiUrl, `/v1/tasks/${id}`, { method: "DELETE" }));
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? "";

  const row = (t: Task) => (
    <TaskRow key={t.id} task={t} today={today} projects={projects} projectName={projectName(t.projectId)} onPatch={(j) => patch(t.id, j)} onDelete={() => remove(t.id)} />
  );

  return (
    <div className="stack">
      <h1>Heute</h1>

      {loaded && projects.length === 0 ? (
        <div className="card" style={{ padding: 16 }}>
          <p style={{ marginTop: 0 }}>Aufgaben gehören zu einem Projekt. Lege zuerst ein Projekt an.</p>
          <a className="btn pri" href="/projects">Zu den Projekten</a>
        </div>
      ) : (
        <form className="stack" onSubmit={create} style={{ gap: 10 }}>
          <input aria-label="Neue Aufgabe" placeholder="Neue Aufgabe …" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="row">
            <select aria-label="Projekt" value={projectId} onChange={(e) => setProjectId(e.target.value)} style={{ flex: 1, minWidth: 150 }}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input aria-label="Fällig am" type="date" value={due} onChange={(e) => setDue(e.target.value)} style={{ flex: 1, minWidth: 150 }} />
            <button className="btn pri" type="submit" disabled={!title.trim() || !projectId}>Hinzufügen</button>
          </div>
        </form>
      )}

      {error && <div className="error" role="alert">{error}</div>}

      {loaded && tasks.length === 0 && projects.length > 0 && <p className="muted">Nichts offen. Gut so.</p>}
      {BUCKETS.map(({ id, title: heading }) => {
        const list = tasks.filter((t) => bucketOf(t, today) === id).sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || b.id.localeCompare(a.id));
        if (list.length === 0) return null;
        return (
          <section key={id} className="stack" style={{ gap: 8 }} aria-label={heading}>
            <h2 className={id === "overdue" ? "warn-text" : undefined}>{heading} <span className="muted small">{list.length}</span></h2>
            <div className="card">{list.map(row)}</div>
          </section>
        );
      })}

      <div>
        <button type="button" className="btn" aria-pressed={showDone} onClick={() => setShowDone((v) => !v)}>{showDone ? "Erledigte ausblenden" : "Erledigte anzeigen"}</button>
      </div>
      {showDone && (done.length === 0 ? <p className="muted">Noch nichts erledigt.</p> : <div className="card">{done.map(row)}</div>)}
    </div>
  );
}

function TaskRow({ task, today, projects, projectName, onPatch, onDelete }: {
  task: Task; today: string; projects: Project[]; projectName: string; onPatch: (j: Partial<Task>) => void; onDelete: () => void;
}) {
  const [draft, setDraft] = useState(task);
  useEffect(() => setDraft(task), [task]);
  const isDone = task.status === "done";
  const overdue = !isDone && task.dueDate !== null && task.dueDate < today;

  return (
    <div className="task">
      <input type="checkbox" aria-label={`${task.title} erledigt`} checked={isDone} onChange={() => onPatch({ status: isDone ? "open" : "done" })} />
      <details>
        <summary>
          <span className={isDone ? "done" : undefined}>{task.title}</span>
          <span className="small muted">
            {[projectName, task.dueDate && (overdue ? `fällig ${formatDate(task.dueDate)}` : formatDate(task.dueDate))].filter(Boolean).join(" · ")}
          </span>
          {task.priority === "high" && !isDone && <span className="chip warn">Hoch</span>}
          {task.status === "in_progress" && <span className="chip ok">In Arbeit</span>}
        </summary>
        <form
          className="stack"
          style={{ gap: 10, padding: "12px 0 4px" }}
          onSubmit={(e) => {
            e.preventDefault();
            onPatch({ title: draft.title, description: draft.description || null, dueDate: draft.dueDate || null, priority: draft.priority, status: draft.status, projectId: draft.projectId });
          }}
        >
          <div className="field"><label>Titel</label><input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></div>
          <div className="field"><label>Beschreibung</label><textarea rows={3} value={draft.description ?? ""} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></div>
          <div className="row">
            <div className="field" style={{ flex: 1, minWidth: 140 }}><label>Fällig am</label><input type="date" value={draft.dueDate ?? ""} onChange={(e) => setDraft({ ...draft, dueDate: e.target.value || null })} /></div>
            <div className="field" style={{ flex: 1, minWidth: 140 }}>
              <label>Priorität</label>
              <select value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value as Task["priority"] })}>
                {Object.entries(PRIORITY).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 140 }}>
              <label>Status</label>
              <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as Task["status"] })}>
                {Object.entries(STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
          </div>
          <div className="field">
            <label>Projekt</label>
            <select value={draft.projectId} onChange={(e) => setDraft({ ...draft, projectId: e.target.value })}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="row">
            <button className="btn pri" type="submit" disabled={!draft.title.trim()}>Speichern</button>
            <button className="btn" type="button" onClick={() => window.confirm("Aufgabe löschen?") && onDelete()}>Löschen</button>
          </div>
        </form>
      </details>
    </div>
  );
}
