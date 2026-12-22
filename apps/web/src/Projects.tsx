// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type Area, type Page, type Project } from "./api";
import { scrollHere } from "./browser";
import { t } from "./i18n";

const STATUS_LABEL: Record<Project["status"], string> = { active: t("Active", "Aktiv"), planned: t("Planned", "Geplant"), paused: t("Paused", "Pausiert"), archived: t("Archived", "Archiviert") };

/** Projects with optional user-defined areas. Nothing is predefined. */
export function Projects({ apiUrl }: { apiUrl: string }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [area, setArea] = useState<string>("");
  const [name, setName] = useState("");
  const [newArea, setNewArea] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const [archived, setArchived] = useState<Project[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  /** The project a search result pointed at. */
  const [foundId] = useState(() => new URLSearchParams(location.search).get("project"));

  async function load() {
    const inArea = `limit=200${area ? `&area=${area}` : ""}`;
    const [p, a, old] = await Promise.all([
      api<Page<Project>>(apiUrl, `/v1/projects?status=active,planned,paused&${inArea}`),
      api<Area[]>(apiUrl, "/v1/areas"),
      api<Page<Project>>(apiUrl, `/v1/projects?status=archived&${inArea}`),
    ]);
    setProjects(p.items);
    setAreas(a);
    setArchived(old.items);
    if (old.items.some((x) => x.id === foundId)) setShowArchived(true);
  }

  useEffect(() => {
    load().catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    setMoved(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? (e.detail ?? e.title) : String(e));
    }
  }

  const createProject = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api(apiUrl, "/v1/projects", { method: "POST", json: { name, areaId: area || null } });
      setName("");
    });
  };

  const createArea = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const a = await api<Area>(apiUrl, "/v1/areas", { method: "POST", json: { name: newArea } });
      setNewArea("");
      setArea(a.id);
    });
  };

  const areaName = (id: string | null) => areas.find((a) => a.id === id)?.name;

  const setStatus = (p: Project, status: Project["status"]) => run(() => api(apiUrl, `/v1/projects/${p.id}`, { method: "PATCH", json: { status } }));
  const move = (p: Project, areaId: string | null) => run(async () => {
    await api(apiUrl, `/v1/projects/${p.id}`, { method: "PATCH", json: { areaId } });
    setMoved(areaId ? t(`“${p.name}” is now in ${areaName(areaId)}.`, `„${p.name}“ ist jetzt im Bereich ${areaName(areaId)}.`) : t(`“${p.name}” is now without an area.`, `„${p.name}“ hat jetzt keinen Bereich.`));
  });
  const row = (p: Project) => (
    <div key={p.id} className={p.id === foundId ? "row found" : "row"} ref={p.id === foundId ? scrollHere : undefined} style={{ padding: "14px 16px", borderTop: "1px solid var(--line)", justifyContent: "space-between" }}>
      <div>
        <div>{p.name}</div>
        {p.targetDate && <div className="small muted">{t(`Target ${p.targetDate}`, `Ziel ${p.targetDate}`)}</div>}
      </div>
      <div className="row">
        {areas.length > 0 && (
          <select style={{ width: "auto", maxWidth: 200 }} aria-label={t(`Area of ${p.name}`, `Bereich von ${p.name}`)} title={t("Move to another area", "In einen anderen Bereich verschieben")} value={p.areaId ?? ""} onChange={(e) => void move(p, e.target.value || null)}>
            <option value="">{t("No area", "Ohne Bereich")}</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
        <span className="chip">{STATUS_LABEL[p.status]}</span>
        {p.status === "archived" ? (
          <button type="button" className="btn" aria-label={t(`Restore ${p.name}`, `${p.name} wiederherstellen`)} onClick={() => setStatus(p, "active")}>{t("Restore", "Wiederherstellen")}</button>
        ) : (
          <button type="button" className="btn" aria-label={t(`Archive ${p.name}`, `${p.name} archivieren`)} onClick={() => window.confirm(t(`Archive “${p.name}”? It leaves the lists; you can restore it under “Archived projects”.`, `„${p.name}“ archivieren? Es verschwindet aus den Listen; unter „Archivierte Projekte“ kannst du es wiederherstellen.`)) && setStatus(p, "archived")}>{t("Archive", "Archivieren")}</button>
        )}
      </div>
    </div>
  );

  return (
    <div className="stack">
      <h1>{t("Projects", "Projekte")}</h1>
      <div className="row" role="group" aria-label={t("Area", "Bereich")}>
        <button type="button" className={area === "" ? "btn pri" : "btn"} onClick={() => setArea("")}>{t("All", "Alle")}</button>
        {areas.map((a) => <button key={a.id} type="button" className={area === a.id ? "btn pri" : "btn"} onClick={() => setArea(a.id)}>{a.name}</button>)}
      </div>

      <form className="row" onSubmit={createProject}>
        <input aria-label={t("New project", "Neues Projekt")} placeholder={t("New project …", "Neues Projekt …")} value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
        <button className="btn pri" type="submit" disabled={!name.trim()}>{t("Create", "Anlegen")}</button>
      </form>

      {error && <div className="error" role="alert">{error}</div>}
      {moved && <div className="chip ok" role="status" style={{ alignSelf: "flex-start" }}>{moved}</div>}

      <div className="card">
        {projects.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{area ? t("No projects in this area yet.", "Noch keine Projekte in diesem Bereich.") : t("No projects yet.", "Noch keine Projekte.")}</p>}
        {projects.map(row)}
      </div>

      {archived.length > 0 && (
        <div className="stack">
          <button type="button" className="btn" style={{ alignSelf: "flex-start" }} aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>{t("Archived projects", "Archivierte Projekte")} ({archived.length})</button>
          {showArchived && <div className="card">{archived.map(row)}</div>}
        </div>
      )}

      <form className="row" onSubmit={createArea}>
        <input aria-label={t("New area", "Neuer Bereich")} placeholder={t("New area, for example a client or a club", "Neuer Bereich, z. B. ein Kunde oder Verein")} value={newArea} onChange={(e) => setNewArea(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
        <button className="btn" type="submit" disabled={!newArea.trim()}>{t("Create area", "Bereich anlegen")}</button>
      </form>
    </div>
  );
}
