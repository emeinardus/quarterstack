// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo, useState } from "react";
import { api, errorText, formatTimestamp, type GitHubConnection, type GitHubStatus, type Page, type Project, type RemoteRepo, type TrackedRepo } from "./api";
import { filterRepos, groupByOwner } from "./githubRepos";
import { t } from "./i18n";

const MAX_AT_ONCE = 50;

/** Connect GitHub accounts, choose repositories and assign them to projects. */
export function GitHub({ apiUrl }: { apiUrl: string }) {
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [tracked, setTracked] = useState<TrackedRepo[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [picking, setPicking] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("github") === "connected") return { ok: true, text: t("GitHub account connected.", "GitHub-Konto verbunden.") };
    if (q.get("github_error")) return { ok: false, text: q.get("github_error")! };
    return null;
  });

  async function load() {
    const [s, repoList, p] = await Promise.all([
      api<GitHubStatus>(apiUrl, "/v1/github"),
      api<{ items: TrackedRepo[] }>(apiUrl, "/v1/github/repositories"),
      api<Page<Project>>(apiUrl, "/v1/projects?status=active,planned,paused&limit=200"),
    ]);
    setStatus(s);
    setTracked(repoList.items);
    setProjects(p.items);
  }

  useEffect(() => {
    if (location.search) history.replaceState(null, "", location.pathname);
    load().catch((e) => setNotice({ ok: false, text: errorText(e) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** One request per repository keeps each one short; failures are kept on the repository and shown in the list. */
  async function syncAll(ids: string[]) {
    for (let i = 0; i < ids.length; i++) {
      setProgress(t(`Fetching pull requests and issues … ${i + 1} of ${ids.length}`, `Hole Pull Requests und Issues … ${i + 1} von ${ids.length}`));
      await api(apiUrl, `/v1/github/repositories/${ids[i]}/sync`, { method: "POST" }).catch(() => undefined);
    }
    setProgress(null);
    await load();
  }

  async function run(fn: () => Promise<unknown>) {
    setNotice(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setNotice({ ok: false, text: errorText(e) });
    }
  }

  const disconnect = (c: GitHubConnection) => {
    if (!confirm(t(`Disconnect “${c.login}”? The stored token and the chosen repositories of this account are removed.`, `„${c.login}“ trennen? Das gespeicherte Token und die ausgewählten Repositories dieses Kontos werden entfernt.`))) return;
    void run(() => api(apiUrl, `/v1/github/connections/${c.id}`, { method: "DELETE" }));
  };

  const connectHref = `${apiUrl}/v1/github/connect?redirect=${encodeURIComponent(location.origin + "/github")}`;
  const connectionOf = (id: string) => status?.connections.find((c) => c.id === id);

  if (!status) return <div className="stack"><h1>GitHub</h1>{notice && <div className="error" role="alert">{notice.text}</div>}</div>;

  return (
    <div className="stack">
      <h1>GitHub</h1>
      {progress && <div className="chip" role="status">{progress}</div>}
      {notice && <div className={notice.ok ? "chip ok" : "error"} role={notice.ok ? "status" : "alert"}>{notice.text}</div>}

      {!status.configured && (
        <div className="card" style={{ padding: 16 }}>
          <p style={{ marginTop: 0 }}>{t("GitHub is not set up on this instance yet.", t("GitHub is not set up on this instance yet.", "GitHub ist auf dieser Instanz noch nicht eingerichtet."))}</p>
          <p className="muted small" style={{ marginBottom: 0 }}>
            {t("Create an OAuth app on GitHub and enter", "Lege bei GitHub eine OAuth-App an und trage")} <code>GITHUB_CLIENT_ID</code> {t("and", "und")} <code>GITHUB_CLIENT_SECRET</code> {t("(docs: “Sign-in” and “GitHub”).", "ein (Doku: „Anmeldung“ und „GitHub“).")}
          </p>
        </div>
      )}

      {status.configured && (
        <section className="stack" aria-label={t("Connected accounts", t("Connected accounts", "Verbundene Konten"))}>
          <h2 style={{ margin: 0 }}>{t("Accounts", t("Accounts", "Konten"))}</h2>
          <div className="card">
            {status.connections.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{t("No account connected yet.", t("No account connected yet.", "Noch kein Konto verbunden."))}</p>}
            {status.connections.map((c) => (
              <div key={c.id} style={{ padding: "14px 16px", borderTop: "1px solid var(--line)" }} className="stack">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div>
                    <div>{c.login}</div>
                    <div className="small muted">{c.scopes ? t(`Permissions: ${c.scopes}`, `Rechte: ${c.scopes}`) : t("Permissions of the GitHub App", "Rechte der GitHub App")}</div>
                  </div>
                  <div className="row">
                    {c.expired && <span className="chip warn">{t("expired", t("expired", "abgelaufen"))}</span>}
                    <button type="button" className="btn" onClick={() => setPicking(picking === c.id ? null : c.id)} disabled={c.expired}>{t("Choose repositories", t("Choose repositories", "Repositories wählen"))}</button>
                    {c.expired && <a className="btn" href={connectHref}>{t("Reconnect", t("Reconnect", "Neu verbinden"))}</a>}
                    <button type="button" className="btn" onClick={() => disconnect(c)}>{t("Disconnect", t("Disconnect", "Trennen"))}</button>
                  </div>
                </div>
                {picking === c.id && (
                  <Picker
                    apiUrl={apiUrl}
                    connection={c}
                    onDone={async (addedIds) => {
                      setPicking(null);
                      await load();
                      if (addedIds.length) await syncAll(addedIds);
                    }}
                    onError={(text) => setNotice({ ok: false, text })}
                  />
                )}
              </div>
            ))}
          </div>
          <div className="row">
            <a className="btn pri" href={connectHref}>{status.connections.length ? t("Connect another account", "Weiteres Konto verbinden") : t("Connect with GitHub", "Mit GitHub verbinden")}</a>
          </div>
          {status.connections.length > 0 && (
            <p className="muted small" style={{ margin: 0 }}>{t("For another account, first sign in to github.com with that account: GitHub always connects the account that is signed in there.", t("For another account, first sign in to github.com with that account: GitHub always connects the account that is signed in there.", "Für ein weiteres Konto zuerst bei github.com mit diesem Konto anmelden: GitHub verbindet immer das Konto, das dort gerade angemeldet ist."))}</p>
          )}
        </section>
      )}

      {tracked.length > 0 && <WebhookHelp webhook={status.webhook} />}

      <section className="stack" aria-label={t("Chosen repositories", t("Chosen repositories", "Ausgewählte Repositories"))}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>{t("Chosen repositories", t("Chosen repositories", "Ausgewählte Repositories"))}</h2>
          {tracked.length > 0 && <a className="btn" href="/github/activity">{t("Pull requests and issues", t("Pull requests and issues", "Pull Requests und Issues"))}</a>}
        </div>
        <div className="card">
          {tracked.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{t("No repositories chosen yet.", t("No repositories chosen yet.", "Noch keine Repositories ausgewählt."))}</p>}
          {tracked.map((r) => (
            <div key={r.id} className="row" style={{ padding: "12px 16px", borderTop: "1px solid var(--line)", justifyContent: "space-between" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ overflowWrap: "anywhere" }}>{r.fullName}</div>
                <div className="row small muted" style={{ gap: 6 }}>
                  {r.private && <span className="chip">{t("private", t("private", "privat"))}</span>}
                  {r.archived && <span className="chip warn">{t("archived", t("archived", "archiviert"))}</span>}
                  <span>{connectionOf(r.connectionId)?.login}</span>
                  <span>{r.syncedAt ? t(`· updated ${formatTimestamp(r.syncedAt)}`, `· aktualisiert ${formatTimestamp(r.syncedAt)}`) : t("· not fetched yet", "· noch nicht abgerufen")}</span>
                  {r.webhookAt && <span className="chip ok" title={t("Last webhook from GitHub", "Letzter Webhook von GitHub")}>live · {formatTimestamp(r.webhookAt)}</span>}
                </div>
                {r.syncError && <div className="small" style={{ color: "#f0bd98" }}>{t("Last fetch failed:", "Letzter Abruf fehlgeschlagen:")} {r.syncError}</div>}
              </div>
              <div className="row">
                <select
                  aria-label={t(`Project for ${r.fullName}`, `Projekt für ${r.fullName}`)}
                  value={r.projectId ?? ""}
                  onChange={(e) => void run(() => api(apiUrl, `/v1/github/repositories/${r.id}`, { method: "PATCH", json: { projectId: e.target.value || null } }))}
                  style={{ minHeight: 44 }}
                >
                  <option value="">{t("No project", t("No project", "Kein Projekt"))}</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <button type="button" className="btn" onClick={() => void run(() => api(apiUrl, `/v1/github/repositories/${r.id}`, { method: "DELETE" }))} aria-label={t(`Remove ${r.fullName}`, `${r.fullName} entfernen`)}>{t("Remove", t("Remove", "Entfernen"))}</button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/** How to switch on live updates. The secret itself is never shown; it lives in the instance's settings. */
function WebhookHelp({ webhook }: { webhook: { enabled: boolean; url: string } }) {
  const [copied, setCopied] = useState(false);
  return (
    <details className="card" style={{ padding: 16 }}>
      <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>{t("Live updates with a webhook (optional)", t("Live updates with a webhook (optional)", "Live-Updates mit Webhook (optional)"))}</summary>
      {webhook.enabled ? (
        <div className="stack" style={{ marginTop: 8 }}>
          <p className="muted small" style={{ margin: 0 }}>
            {t("Without a webhook the data is as fresh as the last fetch. With one, GitHub sends changes right away. Add it on GitHub: Repository → Settings → Webhooks → Add webhook.", t("Without a webhook the data is as fresh as the last fetch. With one, GitHub sends changes right away. Add it on GitHub: Repository → Settings → Webhooks → Add webhook.", "Ohne Webhook sind die Daten so aktuell wie der letzte Abruf. Mit Webhook schickt GitHub Änderungen sofort. Eintragen bei GitHub: Repository → Settings → Webhooks → Add webhook."))}
          </p>
          <dl className="stack small" style={{ margin: 0 }}>
            <div><dt className="muted">Payload URL</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}><code>{webhook.url}</code></dd></div>
            <div><dt className="muted">Content type</dt><dd style={{ margin: 0 }}><code>application/json</code></dd></div>
            <div><dt className="muted">Secret</dt><dd style={{ margin: 0 }}>{t("the value of", "der Wert")} <code>GITHUB_WEBHOOK_SECRET</code> {t("from this instance’s configuration", "aus der Konfiguration dieser Instanz")}</dd></div>
            <div><dt className="muted">Events</dt><dd style={{ margin: 0 }}>{t("“Let me select individual events”:", "„Let me select individual events“:")} <em>Issues</em>, <em>Pull requests</em>, <em>Repositories</em></dd></div>
          </dl>
          <div className="row">
            <button
              type="button"
              className="btn"
              onClick={() => {
                void navigator.clipboard?.writeText(webhook.url).then(() => setCopied(true), () => undefined);
              }}
            >
              {copied ? t("Copied", "Kopiert") : t("Copy address", "Adresse kopieren")}
            </button>
          </div>
          <p className="muted small" style={{ margin: 0 }}>{t("GitHub must be able to reach the address from the internet. The repository then shows “live” with the time of the last webhook.", t("GitHub must be able to reach the address from the internet. The repository then shows “live” with the time of the last webhook.", "Die Adresse muss für GitHub aus dem Internet erreichbar sein. Danach erscheint am Repository „live“ mit der Zeit des letzten Webhooks."))}</p>
        </div>
      ) : (
        <p className="muted small" style={{ marginTop: 8 }}>{t("Webhooks are off: this instance’s configuration is missing", "Webhooks sind aus: In der Konfiguration dieser Instanz fehlt")} <code>GITHUB_WEBHOOK_SECRET</code>.</p>
      )}
    </details>
  );
}

function Picker({ apiUrl, connection, onDone, onError }: { apiUrl: string; connection: GitHubConnection; onDone: (addedIds: string[]) => Promise<void>; onError: (text: string) => void }) {
  const [repos, setRepos] = useState<RemoteRepo[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ items: RemoteRepo[]; truncated: boolean }>(apiUrl, `/v1/github/connections/${connection.id}/available`)
      .then((r) => {
        setRepos(r.items);
        setTruncated(r.truncated);
      })
      .catch((e) => onError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection.id]);

  const groups = useMemo(() => groupByOwner(filterRepos(repos ?? [], query)), [repos, query]);
  const toggle = (name: string) => setChosen((s) => {
    const next = new Set(s);
    if (next.has(name)) next.delete(name);
    else if (next.size < MAX_AT_ONCE) next.add(name);
    return next;
  });

  async function save() {
    setBusy(true);
    try {
      const r = await api<{ items: { id: string }[] }>(apiUrl, "/v1/github/repositories", { method: "POST", json: { connectionId: connection.id, fullNames: [...chosen] } });
      await onDone(r.items.map((x) => x.id));
    } catch (e) {
      onError(errorText(e));
      setBusy(false);
    }
  }

  if (!repos) return <p className="muted small" style={{ margin: 0 }}>{t("Loading repositories …", t("Loading repositories …", "Lade Repositories …"))}</p>;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <input aria-label={t("Filter repositories", t("Filter repositories", "Repositories filtern"))} placeholder={t("Filter …", t("Filter …", "Filtern …"))} value={query} onChange={(e) => setQuery(e.target.value)} />
      {truncated && <p className="muted small" style={{ margin: 0 }}>{t("Only the first 1000 repositories are shown; more cannot be chosen here yet.", t("Only the first 1000 repositories are shown; more cannot be chosen here yet.", "Es werden nur die ersten 1000 Repositories gezeigt; weitere lassen sich hier noch nicht auswählen."))}</p>}
      <div style={{ maxHeight: 360, overflowY: "auto" }} className="stack">
        {groups.length === 0 && <p className="muted small" style={{ margin: 0 }}>{t("No matches.", t("No matches.", "Keine Treffer."))}</p>}
        {groups.map((g) => (
          <div key={g.owner}>
            <div className="small muted" style={{ marginBottom: 4 }}>{g.owner}{g.organization ? t(" · organisation", " · Organisation") : ""}</div>
            {g.repos.map((r) => (
              <label key={r.id} className="row" style={{ minHeight: 44, gap: 10 }}>
                <input
                  type="checkbox"
                  checked={r.trackedId !== null || chosen.has(r.fullName)}
                  disabled={r.trackedId !== null || (!chosen.has(r.fullName) && chosen.size >= MAX_AT_ONCE)}
                  onChange={() => toggle(r.fullName)}
                />
                <span style={{ overflowWrap: "anywhere" }}>{r.name}</span>
                {r.private && <span className="chip">{t("private", t("private", "privat"))}</span>}
                {r.archived && <span className="chip warn">{t("archived", t("archived", "archiviert"))}</span>}
                {r.trackedId && <span className="small muted">{t("chosen", t("chosen", "ausgewählt"))}</span>}
              </label>
            ))}
          </div>
        ))}
      </div>
      <div className="row">
        <button type="button" className="btn pri" disabled={chosen.size === 0 || busy} onClick={() => void save()}>{chosen.size ? t(`Add ${chosen.size}`, `${chosen.size} übernehmen`) : t("Add", "Übernehmen")}</button>
        <button type="button" className="btn" onClick={() => void onDone([])}>{t("Close", t("Close", "Schließen"))}</button>
        {chosen.size >= MAX_AT_ONCE && <span className="small muted">{t(`At most ${MAX_AT_ONCE} at once.`, `Höchstens ${MAX_AT_ONCE} auf einmal.`)}</span>}
      </div>
    </div>
  );
}
