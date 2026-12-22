// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorText, type Page, type Project, type Snippet } from "./api";
import { copyText } from "./browser";
import { t } from "./i18n";

const EMPTY = { id: "", title: "", command: "", projectId: "" };

/** Commands and texts to use again; also found with ⌘K. */
export function Snippets({ apiUrl }: { apiUrl: string }) {
  const [items, setItems] = useState<Snippet[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [draft, setDraft] = useState(EMPTY);
  const [copied, setCopied] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => setItems((await api<{ items: Snippet[] }>(apiUrl, "/v1/snippets")).items), [apiUrl]);
  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
    api<Page<Project>>(apiUrl, "/v1/projects?limit=200").then((p) => setProjects(p.items), () => undefined);
  }, [apiUrl, load]);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const json = { title: draft.title, command: draft.command, projectId: draft.projectId || null };
    void run(async () => {
      await api(apiUrl, draft.id ? `/v1/snippets/${draft.id}` : "/v1/snippets", { method: draft.id ? "PATCH" : "POST", json });
      setDraft(EMPTY);
    });
  }

  const copy = (s: Snippet) => copyText(s.command).then(() => setCopied(s.id), () => setError(t("Copying was blocked by the browser.", "Der Browser hat das Kopieren blockiert.")));

  return (
    <div className="stack">
      <h1>Snippets</h1>
      <form className="stack" onSubmit={save}>
        <input aria-label={t("Title", "Titel")} placeholder={t("Title", "Titel")} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        <textarea aria-label={t("Command or text", "Befehl oder Text")} placeholder={t("Command or text", "Befehl oder Text")} className="mono" rows={3} value={draft.command} onChange={(e) => setDraft({ ...draft, command: e.target.value })} />
        <select aria-label={t("Project", "Projekt")} value={draft.projectId} onChange={(e) => setDraft({ ...draft, projectId: e.target.value })}>
          <option value="">{t("No project", "Ohne Projekt")}</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div className="row">
          <button className="btn pri" type="submit" disabled={!draft.title.trim() || !draft.command.trim()}>{draft.id ? t("Save", "Speichern") : t("Add", "Hinzufügen")}</button>
          {draft.id && <button type="button" className="btn" onClick={() => setDraft(EMPTY)}>{t("Cancel", "Abbrechen")}</button>}
        </div>
      </form>
      {error && <div className="error" role="alert">{error}</div>}
      {items.length === 0 && <p className="muted">{t("No snippets yet.", "Noch keine Snippets.")}</p>}
      {items.map((s) => (
        <div key={s.id} className="card stack" style={{ padding: 16 }}>
          <div>{s.title}</div>
          <pre className="mono small" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{s.command}</pre>
          <div className="row">
            <button type="button" className="btn pri" onClick={() => copy(s)}>{copied === s.id ? t("Copied", "Kopiert") : t("Copy", "Kopieren")}</button>
            <button type="button" className="btn" onClick={() => setDraft({ id: s.id, title: s.title, command: s.command, projectId: s.projectId ?? "" })}>{t("Edit", "Bearbeiten")}</button>
            <button type="button" className="btn" onClick={() => window.confirm(t("Delete this snippet?", "Dieses Snippet löschen?")) && void run(() => api(apiUrl, `/v1/snippets/${s.id}`, { method: "DELETE" }))}>{t("Delete", "Löschen")}</button>
          </div>
        </div>
      ))}
    </div>
  );
}
