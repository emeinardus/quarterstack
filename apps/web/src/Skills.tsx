// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { t } from "./i18n";
import { ChooseSkillStorage, SkillStorageBar } from "./SkillStorage";
import {
  api,
  errorText,
  formatBytes,
  formatTimestamp,
  type Page,
  type Project,
  type SkillDetail,
  type SkillDiffLine,
  type SkillFileChange,
  type SkillFileContent,
  type SkillIssue,
  type SkillSaveResult,
  type SkillStorageView,
  type SkillSummary,
  type SkillVersionRow,
} from "./api";

const STATUS: Record<SkillFileChange["status"], string> = { added: t("new", "neu"), removed: t("removed", "entfernt"), changed: t("changed", "geändert"), same: t("same", "gleich") };

function Issues({ issues }: { issues: SkillIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 4 }}>
      {issues.map((i, n) => (
        <li key={n} className={i.level === "error" ? "error" : "small warn-text"} role={i.level === "error" ? "alert" : undefined}>
          {i.level === "error" ? t("Error", "Fehler") : t("Hint", "Hinweis")}: {i.path ? <span className="mono">{i.path}: </span> : null}{i.message}
        </li>
      ))}
    </ul>
  );
}

/** Skills in the Claude format: a folder with a SKILL.md. Edited, versioned, imported and exported here. */
export function Skills({ apiUrl }: { apiUrl: string }) {
  const [items, setItems] = useState<SkillSummary[]>([]);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get("skill"));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [issues, setIssues] = useState<SkillIssue[]>([]);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState({ name: "", description: "" });
  const [replace, setReplace] = useState(false);

  const [storage, setStorage] = useState<SkillStorageView | null>(null);
  const [changing, setChanging] = useState(false);
  const [syncing, setSyncing] = useState(false);
  /** Counts up when the repository brought something new, so that an open skill is read again. */
  const [fresh, setFresh] = useState(0);

  const load = useCallback(async () => {
    setItems((await api<{ items: SkillSummary[] }>(apiUrl, "/v1/skills")).items);
  }, [apiUrl]);

  /** What the repository has now. The copy is shown at once and stays when GitHub cannot be reached; the bar says why. */
  const sync = useCallback(async () => {
    setSyncing(true);
    try {
      setStorage(await api<SkillStorageView>(apiUrl, "/v1/skills/storage/sync", { method: "POST" }));
      await load();
    } catch {
      setStorage(await api<SkillStorageView>(apiUrl, "/v1/skills/storage"));
    } finally {
      setSyncing(false);
    }
  }, [apiUrl, load]);

  useEffect(() => {
    (async () => {
      const [view] = await Promise.all([api<SkillStorageView>(apiUrl, "/v1/skills/storage"), load()]);
      setStorage(view);
      if (view.connected) await sync();
    })().catch((e) => setError(errorText(e)));
  }, [apiUrl, load, sync]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? items.filter((s) => s.name.includes(q) || s.description.toLowerCase().includes(q)) : items;
  }, [items, filter]);

  function open(id: string | null) {
    setSelected(id);
    setIssues([]);
    setNotice(null);
    history.replaceState(null, "", id ? `/skills?skill=${id}` : "/skills");
  }

  async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    setError(null);
    setBusy(true);
    try {
      return await action();
    } catch (e) {
      setError(errorText(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    const r = await run(() => api<SkillSaveResult>(apiUrl, "/v1/skills", { method: "POST", json: { name: creating.name.trim(), description: creating.description.trim() } }));
    if (r) {
      setCreating({ name: "", description: "" });
      await load();
      open(r.skill.id);
    }
  }

  async function importZip(file: File) {
    const r = await run(() => api<SkillSaveResult>(apiUrl, `/v1/skills/import${replace ? "?replace=true" : ""}`, { method: "POST", body: file, headers: { "content-type": "application/zip" } }));
    if (r) {
      await load();
      setIssues(r.issues);
      setNotice(r.created ? t(`“${r.skill.name}” imported.`, `„${r.skill.name}“ importiert.`) : r.changed ? t(`“${r.skill.name}” updated (version ${r.skill.version}).`, `„${r.skill.name}“ aktualisiert (Version ${r.skill.version}).`) : t(`“${r.skill.name}” is unchanged.`, `„${r.skill.name}“ ist unverändert.`));
      open(r.skill.id);
    }
  }

  if (!storage) return <div className="stack"><h1>Skills</h1>{error ? <div className="error" role="alert">{error}</div> : <p className="muted">{t("Loading …", "Lädt …")}</p>}</div>;
  if (!storage.connected || changing) {
    return (
      <div className="stack">
        <h1>Skills</h1>
        <ChooseSkillStorage
          apiUrl={apiUrl}
          view={storage}
          onCancel={storage.connected ? () => setChanging(false) : undefined}
          onDone={(v) => {
            setStorage(v);
            setChanging(false);
            open(null);
            load().catch((e) => setError(errorText(e)));
          }}
        />
      </div>
    );
  }

  return (
    <div className="stack">
      <h1>Skills</h1>
      <SkillStorageBar view={storage} busy={syncing} onSync={() => void sync().then(() => setFresh((n) => n + 1), (e) => setError(errorText(e)))} onChange={() => setChanging(true)} />
      {error && <div className="error" role="alert">{error}</div>}
      {notice && <div className="small muted" role="status">{notice}</div>}
      <div className="split">
        <div className={`stack${selected ? " hide-narrow" : ""}`}>
          <input type="search" aria-label={t("Filter skills", "Skills filtern")} placeholder={t("Filter skills …", "Skills filtern …")} value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="card">
            {shown.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{items.length === 0 ? t("No skills yet.", "Noch keine Skills.") : t("Nothing found.", "Nichts gefunden.")}</p>}
            {shown.map((s) => (
              <button key={s.id} type="button" className="note-item" aria-current={selected === s.id} onClick={() => open(s.id)}>
                <span>{s.name}</span>
                <span className="small muted">{s.description.replace(/\s+/g, " ").slice(0, 90)}</span>
                <span className="small muted">Version {s.version} · {s.fileCount} {s.fileCount === 1 ? t("file", "Datei") : t("files", "Dateien")} · {formatBytes(s.totalSize)}</span>
              </button>
            ))}
          </div>
          <form className="card editor stack" onSubmit={create}>
            <strong>{t("New skill", "Neuer Skill")}</strong>
            <input aria-label="Name" placeholder={t("name-in-lower-case", "name-in-kleinbuchstaben")} autoCapitalize="none" value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value })} />
            <textarea aria-label={t("Description", "Beschreibung")} rows={2} placeholder={t("When should the skill be used?", "Wann soll der Skill verwendet werden?")} value={creating.description} onChange={(e) => setCreating({ ...creating, description: e.target.value })} />
            <button className="btn pri" type="submit" disabled={busy || !creating.name.trim() || !creating.description.trim()}>{t("Create", "Anlegen")}</button>
          </form>
          <div className="card editor stack">
            <strong>{t("Import ZIP", "ZIP importieren")}</strong>
            <label className="row small" style={{ flexWrap: "nowrap", alignItems: "center" }}><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> {t("Replace a skill of the same name (new version)", "Gleichnamigen Skill ersetzen (neue Version)")}</label>
            <input type="file" aria-label={t("ZIP file", "ZIP-Datei")} accept=".zip,application/zip" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importZip(f); }} />
            <Issues issues={selected ? [] : issues} />
          </div>
        </div>
        {selected && <Editor key={selected} fresh={fresh} apiUrl={apiUrl} id={selected} onClose={() => open(null)} onChanged={load} initialIssues={issues} />}
      </div>
    </div>
  );
}

function Editor({ apiUrl, id, fresh, onClose, onChanged, initialIssues }: { apiUrl: string; id: string; fresh: number; onClose: () => void; onChanged: () => Promise<void>; initialIssues: SkillIssue[] }) {
  const [detail, setDetail] = useState<SkillDetail | null>(null);
  const [path, setPath] = useState("SKILL.md");
  const [file, setFile] = useState<SkillFileContent | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [removed, setRemoved] = useState<string[]>([]);
  const [newPath, setNewPath] = useState("");
  const [label, setLabel] = useState("");
  const [issues, setIssues] = useState<SkillIssue[]>(initialIssues);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [versions, setVersions] = useState<SkillVersionRow[] | null>(null);
  const [changes, setChanges] = useState<{ from: number; items: SkillFileChange[] } | null>(null);
  const [diff, setDiff] = useState<{ path: string; lines: SkillDiffLine[]; binary: boolean } | null>(null);
  const [projects, setProjects] = useState<Project[] | null>(null);

  const reload = useCallback(async () => {
    setDetail(await api<SkillDetail>(apiUrl, `/v1/skills/${id}`));
  }, [apiUrl, id]);

  useEffect(() => {
    reload().catch((e) => setError(errorText(e)));
  }, [reload, fresh]);

  const dirty = Object.keys(drafts).length > 0 || removed.length > 0;
  // The version a change starts from. It stays while there are drafts, so the server notices if the skill moved on.
  const [base, setBase] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!dirty) setBase(detail?.skill.version);
  }, [dirty, detail]);
  const added = Object.keys(drafts).filter((p) => !detail?.files.some((f) => f.path === p));
  const paths = [...(detail?.files.map((f) => f.path) ?? []).filter((p) => !removed.includes(p)), ...added].sort((a, b) => (a < b ? -1 : 1));

  useEffect(() => {
    if (!detail || path in drafts || removed.includes(path)) {
      setFile(null);
      return;
    }
    if (!detail.files.some((f) => f.path === path)) return;
    api<SkillFileContent>(apiUrl, `/v1/skills/${id}/file?path=${encodeURIComponent(path)}`).then(setFile).catch((e) => setError(errorText(e)));
  }, [apiUrl, id, path, detail, drafts, removed]);

  const text = path in drafts ? drafts[path]! : file?.text ?? "";
  const isBinary = !(path in drafts) && file !== null && file.text === null;

  async function run(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function save() {
    void run(async () => {
      const r = await api<SkillSaveResult>(apiUrl, `/v1/skills/${id}`, {
        method: "PATCH",
        json: { put: Object.entries(drafts).map(([p, content]) => ({ path: p, content })), remove: removed, label: label.trim() || undefined, base },
      });
      setIssues(r.issues);
      setDrafts({});
      setRemoved([]);
      setLabel("");
      setNotice(r.changed ? t(`Saved as version ${r.skill.version}.`, `Gespeichert als Version ${r.skill.version}.`) : t("No change compared to the current version.", "Keine Änderung gegenüber der aktuellen Version."));
      if (!paths.includes(path)) setPath("SKILL.md");
      await Promise.all([reload(), onChanged()]);
      setVersions(null);
      setChanges(null);
    });
  }

  function addFile(e: FormEvent) {
    e.preventDefault();
    const p = newPath.trim();
    if (!p) return;
    setDrafts({ ...drafts, [p]: "" });
    setRemoved(removed.filter((x) => x !== p));
    setPath(p);
    setNewPath("");
  }

  function removeFile() {
    if (path in drafts && !detail?.files.some((f) => f.path === path)) {
      const { [path]: _gone, ...rest } = drafts;
      setDrafts(rest);
    } else {
      const { [path]: _gone, ...rest } = drafts;
      setDrafts(rest);
      setRemoved([...removed, path]);
    }
    setPath("SKILL.md");
  }

  const loadVersions = () =>
    run(async () => {
      setVersions((await api<{ items: SkillVersionRow[] }>(apiUrl, `/v1/skills/${id}/versions`)).items);
    });

  const compareWith = (from: number) =>
    run(async () => {
      setDiff(null);
      setChanges({ from, items: (await api<{ items: SkillFileChange[] }>(apiUrl, `/v1/skills/${id}/compare?from=${from}&to=${detail!.skill.version}`)).items });
    });

  const showDiff = (p: string, from: number) =>
    run(async () => {
      const d = await api<{ binary: boolean; lines: SkillDiffLine[] }>(apiUrl, `/v1/skills/${id}/diff?path=${encodeURIComponent(p)}&from=${from}&to=${detail!.skill.version}`);
      setDiff({ path: p, ...d });
    });

  const restore = (n: number) =>
    run(async () => {
      const r = await api<SkillSaveResult>(apiUrl, `/v1/skills/${id}/restore`, { method: "POST", json: { version: n } });
      setNotice(t(`Version ${n} restored as version ${r.skill.version}.`, `Version ${n} wiederhergestellt als Version ${r.skill.version}.`));
      setDrafts({});
      setRemoved([]);
      setChanges(null);
      setDiff(null);
      await Promise.all([reload(), onChanged(), loadVersions()]);
    });

  const duplicate = () => {
    const name = prompt(t("Name of the copy (lower case, digits, hyphens)", "Name der Kopie (Kleinbuchstaben, Ziffern, Bindestriche)"), `${detail!.skill.name}-copy`);
    if (!name) return;
    void run(async () => {
      const r = await api<SkillSaveResult>(apiUrl, `/v1/skills/${id}/duplicate`, { method: "POST", json: { name } });
      await onChanged();
      location.assign(`/skills?skill=${r.skill.id}`);
    });
  };

  const remove = () => {
    if (!confirm(t(`Delete skill “${detail!.skill.name}” with all versions? Its folder is deleted in the repository too; the history on GitHub keeps it.`, `Skill „${detail!.skill.name}“ mit allen Versionen löschen? Sein Ordner wird auch im Repository gelöscht, im Verlauf auf GitHub bleibt er erhalten.`))) return;
    void run(async () => {
      await api(apiUrl, `/v1/skills/${id}`, { method: "DELETE" });
      await onChanged();
      onClose();
    });
  };

  const openProjects = () =>
    run(async () => {
      setProjects((await api<Page<Project>>(apiUrl, "/v1/projects?status=active,planned,paused")).items);
    });

  const toggleProject = (pid: string) =>
    run(async () => {
      const cur = detail!.skill.projectIds;
      const next = cur.includes(pid) ? cur.filter((x) => x !== pid) : [...cur, pid];
      await api(apiUrl, `/v1/skills/${id}/projects`, { method: "PUT", json: { projectIds: next } });
      await Promise.all([reload(), onChanged()]);
    });

  if (!detail) return <div className="stack">{error ? <div className="error" role="alert">{error}</div> : <p className="muted">{t("Loading …", "Lädt …")}</p>}</div>;
  const s = detail.skill;

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button type="button" className="btn show-narrow" onClick={onClose}>{t("← All skills", "← Alle Skills")}</button>
        <h2 style={{ margin: 0 }}>{s.name}</h2>
        <span className="small muted">Version {s.version}</span>
      </div>
      <p className="muted" style={{ margin: 0 }}>{s.description}</p>
      {error && <div className="error" role="alert">{error}</div>}
      {notice && <div className="small muted" role="status">{notice}</div>}
      <Issues issues={[...issues, ...detail.issues.filter((i) => !issues.some((x) => x.code === i.code && x.path === i.path))]} />

      <div className="card editor stack">
        <div className="chips" role="tablist" aria-label={t("Files", "Dateien")}>
          {paths.map((p) => (
            <button key={p} type="button" className="chip" aria-pressed={p === path} onClick={() => setPath(p)}>{p}{p in drafts ? " •" : ""}</button>
          ))}
        </div>
        <form className="row" onSubmit={addFile} style={{ flexWrap: "nowrap" }}>
          <input aria-label={t("New file", "Neue Datei")} placeholder="scripts/helper.py" autoCapitalize="none" value={newPath} onChange={(e) => setNewPath(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
          <button className="btn" type="submit" disabled={!newPath.trim()}>{t("Add file", "Datei hinzufügen")}</button>
        </form>
        {isBinary ? (
          <p className="muted">{t("Binary file", "Binärdatei")} · {formatBytes(file!.size)} · {t("not shown. It is kept unchanged when saving.", "wird nicht angezeigt. Sie bleibt beim Speichern unverändert erhalten.")}</p>
        ) : (
          <textarea className="body" aria-label={t(`Content of ${path}`, `Inhalt von ${path}`)} spellCheck={false} value={text} onChange={(e) => setDrafts({ ...drafts, [path]: e.target.value })} />
        )}
        <div className="row">
          <input aria-label={t("Version note", "Notiz zur Version")} placeholder={t("Version note (optional)", "Notiz zur Version (optional)")} value={label} onChange={(e) => setLabel(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
          <button className="btn pri" type="button" disabled={busy || !dirty} onClick={save}>{t("Save", "Speichern")}</button>
          {path !== "SKILL.md" && <button className="btn" type="button" onClick={removeFile}>{t("Remove file", "Datei entfernen")}</button>}
        </div>
        {dirty && <div className="small muted">{t("Unsaved changes.", "Ungespeicherte Änderungen.")}</div>}
      </div>

      <div className="row">
        <a className="btn" href={`${apiUrl}/v1/skills/${id}/export`} download>{t("Export ZIP", "ZIP exportieren")}</a>
        <button className="btn" type="button" onClick={duplicate} disabled={busy}>{t("Duplicate", "Duplizieren")}</button>
        <button className="btn" type="button" onClick={() => void (versions ? setVersions(null) : loadVersions())}>{versions ? t("Hide versions", "Versionen ausblenden") : t("Versions", "Versionen")}</button>
        <button className="btn" type="button" onClick={() => void (projects ? setProjects(null) : openProjects())}>{t("Projects", "Projekte")}</button>
        <button className="btn" type="button" onClick={remove} disabled={busy}>{t("Delete", "Löschen")}</button>
      </div>

      {projects && (
        <div className="card editor stack">
          <strong>{t("Linked projects", "Zugeordnete Projekte")}</strong>
          {projects.length === 0 && <p className="muted">{t("No projects yet.", "Noch keine Projekte.")}</p>}
          {projects.map((p) => (
            <label key={p.id} className="row"><input type="checkbox" checked={s.projectIds.includes(p.id)} disabled={busy} onChange={() => void toggleProject(p.id)} /> {p.name}</label>
          ))}
        </div>
      )}

      {versions && (
        <div className="card">
          {versions.map((v) => (
            <div key={v.number} className="item">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <strong>Version {v.number}{v.number === s.version ? t(" (current)", " (aktuell)") : ""}</strong>
                <span className="small muted">{formatTimestamp(v.createdAt)}</span>
              </div>
              <div className="small muted">{v.label ?? "—"} · {v.fileCount} {v.fileCount === 1 ? t("file", "Datei") : t("files", "Dateien")} · {formatBytes(v.totalSize)}</div>
              {v.number !== s.version && (
                <div className="row">
                  <button type="button" className="btn" onClick={() => void compareWith(v.number)} disabled={busy}>{t("Compare with current", "Mit aktueller vergleichen")}</button>
                  <button type="button" className="btn" onClick={() => void restore(v.number)} disabled={busy || dirty}>{t("Restore", "Wiederherstellen")}</button>
                </div>
              )}
              {changes?.from === v.number && (
                <div className="stack">
                  {changes.items.filter((c) => c.status !== "same").length === 0 && <span className="small muted">{t("No differences.", "Keine Unterschiede.")}</span>}
                  {changes.items.filter((c) => c.status !== "same").map((c) => (
                    <button key={c.path} type="button" className="chip" onClick={() => void showDiff(c.path, v.number)}>{c.path} · {STATUS[c.status]}</button>
                  ))}
                </div>
              )}
              {changes?.from === v.number && diff && (
                diff.binary ? <p className="small muted">{diff.path} {t("is a binary file.", "ist eine Binärdatei.")}</p> : (
                  <pre className="mono small" style={{ overflowX: "auto", margin: 0 }} aria-label={t(`Difference in ${diff.path}`, `Unterschied in ${diff.path}`)}>
                    {diff.lines.map((l, n) => <div key={n} style={{ color: l.t === "add" ? "#9fd9b4" : l.t === "del" ? "#f0a8a0" : undefined }}>{l.t === "add" ? "+ " : l.t === "del" ? "- " : "  "}{l.line}</div>)}
                  </pre>
                )
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
