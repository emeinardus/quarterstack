// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { api, errorText, formatTimestamp, safeHref, type Issue, type PullRequest, type TrackedRepo } from "./api";
import { refreshGitHub } from "./autoRefresh";
import { t } from "./i18n";

type Tab = "pulls" | "issues";

/** Pull requests and issues of the tracked repositories, as last copied from GitHub. */
export function Activity({ apiUrl }: { apiUrl: string }) {
  const [tab, setTab] = useState<Tab>("pulls");
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [repo, setRepo] = useState("");
  const [repos, setRepos] = useState<TrackedRepo[]>([]);
  const [pulls, setPulls] = useState<PullRequest[] | null>(null);
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    const q = `?${repo ? `repo=${repo}&` : ""}${onlyOpen ? "state=open&" : ""}limit=200`;
    const [r, p, i] = await Promise.all([
      api<{ items: TrackedRepo[] }>(apiUrl, "/v1/github/repositories"),
      api<{ items: PullRequest[] }>(apiUrl, `/v1/github/pull-requests${q}`),
      api<{ items: Issue[] }>(apiUrl, `/v1/github/issues${q}`),
    ]);
    setRepos(r.items);
    setPulls(p.items);
    setIssues(i.items);
  }

  useEffect(() => {
    load().catch((e) => setNotice({ ok: false, text: errorText(e) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, onlyOpen]);

  // Old data is fetched again on opening, and then shown.
  useEffect(() => {
    void refreshGitHub(apiUrl).then((fetched) => {
      if (fetched) load().catch(() => undefined);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiUrl]);

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && void load().catch(() => undefined);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, onlyOpen]);

  async function refresh() {
    setNotice(null);
    const targets = repo ? repos.filter((r) => r.id === repo) : repos;
    let failed = 0;
    for (let i = 0; i < targets.length; i++) {
      setProgress(t(`Refreshing … ${i + 1} of ${targets.length}`, `Aktualisiere … ${i + 1} von ${targets.length}`));
      await api(apiUrl, `/v1/github/repositories/${targets[i]!.id}/sync`, { method: "POST" }).catch(() => failed++);
    }
    setProgress(null);
    await load().catch((e) => setNotice({ ok: false, text: errorText(e) }));
    if (failed) setNotice({ ok: false, text: t(`${failed} of ${targets.length} repositories could not be fetched. See the repositories for details.`, `${failed} von ${targets.length} Repositories konnten nicht abgerufen werden. Details stehen bei den Repositories.`) });
  }

  async function toTask(issue: Issue) {
    setNotice(null);
    if (!issue.projectId) {
      setNotice({ ok: false, text: t("Link the repository to a project first (More → GitHub), then this can become a task.", "Ordne das Repository zuerst einem Projekt zu (Mehr → GitHub), dann kann daraus eine Aufgabe werden.") });
      return;
    }
    try {
      const r = await api<{ created: boolean }>(apiUrl, `/v1/github/issues/${issue.id}/task`, { method: "POST" });
      setNotice({ ok: true, text: r.created ? t(`Task for “${issue.title}” created (Today).`, `Aufgabe zu „${issue.title}“ angelegt (Heute).`) : t("There is already a task for this issue.", "Zu diesem Issue gibt es schon eine Aufgabe.") });
    } catch (e) {
      setNotice({ ok: false, text: errorText(e) });
    }
  }

  const items = tab === "pulls" ? pulls : issues;
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1 style={{ margin: 0 }}>Code</h1>
        <button type="button" className="btn" onClick={() => void refresh()} disabled={!!progress || repos.length === 0}>{t("Refresh", "Aktualisieren")}</button>
      </div>
      {progress && <div className="chip" role="status">{progress}</div>}
      {notice && <div className={notice.ok ? "chip ok" : "error"} role={notice.ok ? "status" : "alert"}>{notice.text}</div>}

      <div className="row" role="tablist" aria-label={t("Kind", "Art")}>
        <button type="button" role="tab" aria-selected={tab === "pulls"} className={tab === "pulls" ? "btn pri" : "btn"} onClick={() => setTab("pulls")}>Pull Requests</button>
        <button type="button" role="tab" aria-selected={tab === "issues"} className={tab === "issues" ? "btn pri" : "btn"} onClick={() => setTab("issues")}>Issues</button>
      </div>
      <div className="row">
        <select aria-label="Repository" value={repo} onChange={(e) => setRepo(e.target.value)} style={{ minHeight: 44 }}>
          <option value="">{t("All repositories", "Alle Repositories")}</option>
          {repos.map((r) => <option key={r.id} value={r.id}>{r.fullName}</option>)}
        </select>
        <label className="row" style={{ minHeight: 44, gap: 8 }}>
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
          {t("Open only", "Nur offene")}
        </label>
      </div>

      <div className="card">
        {repos.length === 0 && items !== null && <p className="muted" style={{ padding: 16, margin: 0 }}>{t("No repositories chosen yet.", "Noch keine Repositories ausgewählt.")} <a href="/github" style={{ textDecoration: "underline" }}>{t("Set up GitHub", "GitHub einrichten")}</a></p>}
        {repos.length > 0 && items?.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{onlyOpen ? t("Nothing open.", "Nichts Offenes.") : t("Nothing found.", "Nichts gefunden.")} {t("“Refresh” fetches the latest state from GitHub.", "Mit „Aktualisieren“ holst du den neuesten Stand von GitHub.")}</p>}
        {tab === "pulls" && pulls?.map((p) => (
          <div key={p.id} style={{ padding: "12px 16px", borderTop: "1px solid var(--line)" }} className="stack">
            <div style={{ overflowWrap: "anywhere" }}>
              <Title url={p.url} text={`#${p.number} ${p.title}`} />
            </div>
            <div className="row small muted" style={{ gap: 6 }}>
              <span>{p.repoFullName}</span>
              {p.author && <span>· {p.author}</span>}
              <span>· {formatTimestamp(p.updatedAt)}</span>
              {p.draft && <span className="chip">{t("Draft", "Entwurf")}</span>}
              {p.state === "merged" && <span className="chip ok">{t("merged", "gemergt")}</span>}
              {p.state === "closed" && <span className="chip warn">{t("closed", "geschlossen")}</span>}
              {p.labels.map((l) => <span key={l} className="chip">{l}</span>)}
            </div>
          </div>
        ))}
        {tab === "issues" && issues?.map((i) => (
          <div key={i.id} style={{ padding: "12px 16px", borderTop: "1px solid var(--line)" }} className="stack">
            <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
              <div style={{ overflowWrap: "anywhere", minWidth: 0, flex: 1 }}>
                <Title url={i.url} text={`#${i.number} ${i.title}`} />
              </div>
              <button type="button" className="btn" onClick={() => void toTask(i)} title={i.projectId ? undefined : t("Link the repository to a project first.", "Ordne das Repository zuerst einem Projekt zu.")}>{t("As task", "Als Aufgabe")}</button>
            </div>
            <div className="row small muted" style={{ gap: 6 }}>
              <span>{i.repoFullName}</span>
              {i.author && <span>· {i.author}</span>}
              <span>· {formatTimestamp(i.updatedAt)}</span>
              {i.state === "closed" && <span className="chip warn">{t("closed", "geschlossen")}</span>}
              {i.assignees.length > 0 && <span>· {t("assigned:", "zugewiesen:")} {i.assignees.join(", ")}</span>}
              {i.labels.map((l) => <span key={l} className="chip">{l}</span>)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Title({ url, text }: { url: string; text: string }) {
  const href = safeHref(url);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>{text}</a> : <span>{text}</span>;
}
