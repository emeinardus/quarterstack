// SPDX-License-Identifier: AGPL-3.0-only
import { Focus } from "./Focus";
import { Empty } from "./Empty";
import { refreshGitHub } from "./autoRefresh";
import { useCallback, useEffect, useState } from "react";
import { api, errorText, formatDate, formatTimestamp, safeHref, type Dashboard as Data, type Page, type Project } from "./api";
import { locale, t } from "./i18n";

const SOURCES = [
  { id: "", label: t("All", "Alle") },
  { id: "github", label: "GitHub" },
  { id: "task", label: t("Tasks", "Aufgaben") },
  { id: "note", label: t("Notes", "Notizen") },
] as const;
const KIND = { "pull request": "PR", issue: "Issue", task: t("Task", "Aufgabe"), note: t("Note", "Notiz") } as const;
const ACTION = { created: t("created", "angelegt"), updated: t("updated", "geändert"), done: t("done", "erledigt"), closed: t("closed", "geschlossen"), merged: t("merged", "gemergt") } as const;
const PRIORITY = { low: t("Low", "Niedrig"), medium: t("Medium", "Mittel"), high: t("High", "Hoch") } as const;

/** The start page: what is due, what waits for your review, what happened. Read from your own database only. */
export function Dashboard({ apiUrl }: { apiUrl: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState("");
  const [source, setSource] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const q = new URLSearchParams();
    if (project) q.set("project", project);
    if (source) q.set("source", source);
    setData(await api<Data>(apiUrl, `/v1/dashboard?${q}`));
  }, [apiUrl, project, source]);

  useEffect(() => {
    setError(null);
    load().catch((e) => setError(errorText(e)));
    void refreshGitHub(apiUrl).then((fetched) => {
      if (fetched) load().catch(() => undefined);
    });
  }, [apiUrl, load]);

  useEffect(() => {
    api<Page<Project>>(apiUrl, "/v1/projects?status=active,planned,paused&limit=200").then((p) => setProjects(p.items), () => undefined);
  }, [apiUrl]);

  async function complete(id: string) {
    setError(null);
    try {
      await api(apiUrl, `/v1/tasks/${id}`, { method: "PATCH", json: { status: "done" } });
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!data) return error ? <div className="error" role="alert">{error}</div> : null;
  const tiles = [
    { n: data.counts.dueToday, label: t("due today", "heute fällig"), href: "/tasks" },
    { n: data.counts.overdue, label: t("overdue", "überfällig"), href: "/tasks", warn: data.counts.overdue > 0 },
    // Without repositories these two could only ever say zero.
    ...(data.sync ? [
      { n: data.counts.reviews, label: t("waiting for you", "warten auf dich"), href: "/github/activity" },
      { n: data.counts.openPulls, label: t("open PRs", "offene PRs"), href: "/github/activity" },
    ] : []),
  ];
  const quiet = data.activity.length === 0 && source === "";
  const day = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${data.today}T00:00:00Z`));

  return (
    <div className="stack">
      <div>
        <div className="small muted">{day}</div>
        <h1>{t("Today", "Heute")}</h1>
      </div>
      <Focus apiUrl={apiUrl} />
      {error && <div className="error" role="alert">{error}</div>}
      {projects.length > 0 && (
        <select aria-label={t("Filter by project", "Nach Projekt filtern")} value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">{t("All projects", "Alle Projekte")}</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      <div className="tiles">
        {tiles.map((x) => (
          <a key={x.label} className="card tile" href={x.href}>
            <div className={x.warn ? "num warn-text" : "num"}>{x.n}</div>
            <div className="small muted">{x.label}</div>
          </a>
        ))}
      </div>

      <div className="dash">
        <div className="stack">
          {data.reviews.length > 0 && (
            <section className="card" aria-labelledby="rv">
              <div className="hd"><h2 id="rv">{t("Waiting for your review", "Wartet auf dein Review")}</h2><a className="small" href="/reviews">Reviews</a></div>
              {data.reviews.map((r) => (
                <a key={`${r.repo}#${r.number}`} className="hit" href={safeHref(r.url)} target="_blank" rel="noreferrer">
                  <span>{r.title}</span>
                  <span className="mono muted">{r.repo} #{r.number}{r.author && ` · ${r.author}`}</span>
                </a>
              ))}
            </section>
          )}

          <section className="card" aria-labelledby="tk">
            <div className="hd"><h2 id="tk">{t("Tasks", "Aufgaben")}</h2><a className="small" href="/tasks">{data.counts.open} {t("open", "offen")}</a></div>
            {data.tasks.length === 0 && (data.counts.open === 0
              ? <Empty text={t("No open tasks.", "Keine offenen Aufgaben.")} href="/capture?kind=task" label={t("Add a task", "Aufgabe anlegen")} />
              : <p className="muted" style={{ padding: "0 16px" }}>{t("Nothing is due today.", "Heute ist nichts fällig.")}</p>)}
            {data.tasks.map((x) => (
              <div key={x.id} className="task">
                <input type="checkbox" id={`d-${x.id}`} checked={false} onChange={() => void complete(x.id)} />
                <label htmlFor={`d-${x.id}`} style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                  <div>{x.title}</div>
                  <div className="small muted">{x.projectName} · {PRIORITY[x.priority]}</div>
                </label>
                {x.dueDate && <span className={x.dueDate < data.today ? "chip warn" : "chip"}>{x.dueDate < data.today ? formatDate(x.dueDate) : t("today", "heute")}</span>}
              </div>
            ))}
          </section>
        </div>

        <div className="stack">
          {!data.sync && (
            <section className="card" aria-labelledby="gh">
              <div className="hd"><h2 id="gh">GitHub</h2></div>
              <Empty text={t("Pull requests, issues and reviews of your repositories.", "Pull Requests, Issues und Reviews deiner Repositories.")} href="/github" />
            </section>
          )}
          {data.cloudAccounts === 0 && (
            <section className="card" aria-labelledby="cs">
              <div className="hd"><h2 id="cs">{t("Cloud usage", "Cloud-Verbrauch")}</h2></div>
              <Empty text={t("How much of your providers’ quotas is used.", "Wie viel von den Kontingenten deiner Anbieter verbraucht ist.")} href="/cloud?add=1" />
            </section>
          )}
          {!quiet && <section className="stack" style={{ gap: 10 }} aria-labelledby="ac">
            <h2 id="ac">{t("Activity", "Aktivität")}</h2>
            <div className="chips" role="group" aria-label={t("Filter by source", "Nach Quelle filtern")}>
              {SOURCES.map((s) => <button key={s.id} type="button" className="chip" aria-pressed={source === s.id} onClick={() => setSource(s.id)}>{s.label}</button>)}
            </div>
            <div className="card">
              {data.activity.length === 0 && <p className="muted" style={{ padding: "0 16px" }}>{t("Nothing has happened yet.", "Noch ist nichts passiert.")}</p>}
              {data.activity.map((a, i) => {
                const href = a.url ? safeHref(a.url) : a.source === "task" ? "/tasks" : "/knowledge";
                return (
                  <a key={i} className="hit" href={href} {...(a.url && { target: "_blank", rel: "noreferrer" })}>
                    <span>{a.title}</span>
                    <span className="small muted">{KIND[a.kind]} {ACTION[a.action]}{a.ref && ` · ${a.ref}`}{a.projectName && ` · ${a.projectName}`} · {formatTimestamp(a.at)}</span>
                  </a>
                );
              })}
            </div>
          </section>}

          {data.quotas.length > 0 && (
            <section className="card" aria-labelledby="cq">
              <div className="hd"><h2 id="cq">{t("Cloud quota", "Cloud-Kontingent")}</h2><a className="small" href="/cloud">{t("All", "Alle")}</a></div>
              {data.quotas.map((q) => (
                <div key={`${q.account}-${q.metric}`} className="item">
                  <div className="row" style={{ justifyContent: "space-between" }}><span className="small">{q.account} · {q.metric}</span><span className="small muted">{Math.round(q.percent)} %</span></div>
                  <div className={`meter${q.percent >= 95 ? " crit" : q.percent >= 80 ? " warn" : ""}`}><span style={{ width: `${Math.min(100, q.percent)}%` }} /></div>
                </div>
              ))}
            </section>
          )}

          {data.sync && (
            <p className="small muted">
              <a href="/github">GitHub</a>: {data.sync.lastAt ? `${t("last synced", "zuletzt abgeglichen")} ${formatTimestamp(data.sync.lastAt)}` : t("not synced yet", "noch nicht abgeglichen")}
              {data.sync.failed > 0 && <span className="warn-text"> · {data.sync.failed} {t("repositories with errors", "Repositories mit Fehlern")}</span>}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
