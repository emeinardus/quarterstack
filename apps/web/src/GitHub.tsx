// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo, useState } from "react";
import { api, errorText, formatTimestamp, type GitHubConnection, type GitHubStatus, type Area, type Page, type Project, type RemoteRepo, type TrackedRepo } from "./api";
import { filterRepos, groupByOwner } from "./githubRepos";
import { copyText, newKey } from "./browser";
import { t } from "./i18n";
import { ProjectPicker } from "./ProjectPicker";
import { ConnectGitHub } from "./ConnectGitHub";
import { refreshGitHub } from "./autoRefresh";

const MAX_AT_ONCE = 50;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const NEW_AREA = "new";

/** Connect GitHub accounts, choose repositories and assign them to projects. */
export function GitHub({ apiUrl, admin }: { apiUrl: string; admin: boolean }) {
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [tracked, setTracked] = useState<TrackedRepo[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [picking, setPicking] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("github") === "connected") return { ok: true, text: t("GitHub account connected.", "GitHub-Konto verbunden.") };
    if (q.get("github_error")) return { ok: false, text: q.get("github_error")! };
    return null;
  });

  async function load() {
    const [s, repoList, p, a] = await Promise.all([
      api<GitHubStatus>(apiUrl, "/v1/github"),
      api<{ items: TrackedRepo[] }>(apiUrl, "/v1/github/repositories"),
      api<Page<Project>>(apiUrl, "/v1/projects?status=active,planned,paused&limit=200"),
      api<Area[]>(apiUrl, "/v1/areas"),
    ]);
    setStatus(s);
    setTracked(repoList.items);
    setProjects(p.items);
    setAreas(a);
  }

  useEffect(() => {
    if (location.search) history.replaceState(null, "", location.pathname);
    load()
      .then(async () => {
        if (await refreshGitHub(apiUrl)) await load();
      })
      .catch((e) => setNotice({ ok: false, text: errorText(e) }));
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
    if (!confirm(t(`Disconnect “${c.login}”? The stored token and the chosen repositories of this account are removed. If your skills live in one of them, they cannot be changed here until you choose a repository again.`, `„${c.login}“ trennen? Das gespeicherte Token und die ausgewählten Repositories dieses Kontos werden entfernt. Liegen deine Skills in einem davon, lassen sie sich hier erst wieder ändern, wenn du erneut ein Repository wählst.`))) return;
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

      {!status.configured && <ConnectGitHub apiUrl={apiUrl} admin={admin} setup={status.setup} mode={status.mode} />}

      {status.configured && (
        <section className="stack" aria-label={t("Connected accounts", "Verbundene Konten")}>
          <h2 style={{ margin: 0 }}>{t("Accounts", "Konten")}</h2>
          <div className="card">
            {status.connections.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{t("No account connected yet.", "Noch kein Konto verbunden.")}</p>}
            {status.connections.map((c) => (
              <div key={c.id} style={{ padding: "14px 16px", borderTop: "1px solid var(--line)" }} className="stack">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div>
                    <div>{c.login}</div>
                    <div className="small muted">{c.scopes ? t(`Permissions: ${c.scopes}`, `Rechte: ${c.scopes}`) : t("Permissions of the GitHub App", "Rechte der GitHub App")}</div>
                  </div>
                  <div className="row">
                    {c.expired && <span className="chip warn">{t("expired", "abgelaufen")}</span>}
                    <button type="button" className="btn" onClick={() => setPicking(picking === c.id ? null : c.id)} disabled={c.expired}>{t("Choose repositories", "Repositories wählen")}</button>
                    {c.expired && <a className="btn" href={connectHref}>{t("Reconnect", "Neu verbinden")}</a>}
                    <button type="button" className="btn" onClick={() => disconnect(c)}>{t("Disconnect", "Trennen")}</button>
                  </div>
                </div>
                {picking === c.id && (
                  <Picker
                    apiUrl={apiUrl}
                    connection={c}
                    areas={areas}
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
            {status.installUrl && <a className="btn" href={status.installUrl} target="_blank" rel="noreferrer">{t("Choose repositories at GitHub", "Repositories bei GitHub freigeben")}</a>}
          </div>
          {status.connections.length > 0 && (
            <p className="muted small" style={{ margin: 0 }}>{t("For another account, first sign in to github.com with that account: GitHub always connects the account that is signed in there.", "Für ein weiteres Konto zuerst bei github.com mit diesem Konto anmelden: GitHub verbindet immer das Konto, das dort gerade angemeldet ist.")}</p>
          )}
        </section>
      )}

      {tracked.length > 0 && <WebhookHelp apiUrl={apiUrl} admin={admin} webhook={status.webhook} />}

      <section className="stack" aria-label={t("Chosen repositories", "Ausgewählte Repositories")}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>{t("Chosen repositories", "Ausgewählte Repositories")}</h2>
          {tracked.length > 0 && <a className="btn" href="/github/activity">{t("Pull requests and issues", "Pull Requests und Issues")}</a>}
        </div>
        <div className="card">
          {tracked.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{t("No repositories chosen yet.", "Noch keine Repositories ausgewählt.")}</p>}
          {tracked.map((r) => (
            <div key={r.id} className="row" style={{ padding: "12px 16px", borderTop: "1px solid var(--line)", justifyContent: "space-between" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ overflowWrap: "anywhere" }}>{r.fullName}</div>
                <div className="row small muted" style={{ gap: 6 }}>
                  {r.private && <span className="chip">{t("private", "privat")}</span>}
                  {r.archived && <span className="chip warn">{t("archived", "archiviert")}</span>}
                  <span>{connectionOf(r.connectionId)?.login}</span>
                  <span>{r.syncedAt ? t(`· updated ${formatTimestamp(r.syncedAt)}`, `· aktualisiert ${formatTimestamp(r.syncedAt)}`) : t("· not fetched yet", "· noch nicht abgerufen")}</span>
                  {r.webhookAt && <span className="chip ok" title={t("Last webhook from GitHub", "Letzter Webhook von GitHub")}>live · {formatTimestamp(r.webhookAt)}</span>}
                </div>
                {r.syncError && <div className="small" style={{ color: "#f0bd98" }}>{t("Last fetch failed:", "Letzter Abruf fehlgeschlagen:")} {r.syncError}</div>}
              </div>
              <div className="row">
                <ProjectPicker
                  label={t(`Project for ${r.fullName}`, `Projekt für ${r.fullName}`)}
                  value={r.projectId}
                  projects={projects}
                  areas={areas}
                  onChange={(projectId) => void run(() => api(apiUrl, `/v1/github/repositories/${r.id}`, { method: "PATCH", json: { projectId } }))}
                  create={{ label: t(`+ New project “${r.fullName.split("/")[1]}”`, `+ Neues Projekt „${r.fullName.split("/")[1]}“`), run: () => void run(() => api(apiUrl, "/v1/github/projects", { method: "POST", json: { repositoryIds: [r.id], areaId: areas.find((a) => sameName(a.name, r.fullName.split("/")[0]!))?.id ?? null } })) }}
                />
                <button type="button" className="btn" onClick={() => confirm(t(`Remove “${r.fullName}”? Its copied pull requests and issues and its reviews are deleted here; nothing changes on GitHub.`, `„${r.fullName}“ entfernen? Die kopierten Pull Requests und Issues und die Reviews dazu werden hier gelöscht; bei GitHub ändert sich nichts.`)) && void run(() => api(apiUrl, `/v1/github/repositories/${r.id}`, { method: "DELETE" }))} aria-label={t(`Remove ${r.fullName}`, `${r.fullName} entfernen`)}>{t("Remove", "Entfernen")}</button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/** How to switch on live updates. A stored secret is never shown; an admin makes a new one here and sees it once. */
function WebhookHelp({ apiUrl, admin, webhook }: { apiUrl: string; admin: boolean; webhook: { enabled: boolean; url: string } }) {
  const [copied, setCopied] = useState<"url" | "secret" | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const copy = (what: "url" | "secret", text: string) => copyText(text).then(() => setCopied(what), () => setError(t("The browser refused to copy.", "Kopieren wurde vom Browser verweigert.")));

  async function renew() {
    if (webhook.enabled && !confirm(t("Make a new webhook secret? Webhooks you set up already need the new one, too.", "Neues Webhook-Secret erzeugen? Bereits eingerichtete Webhooks brauchen dann auch das neue."))) return;
    setError(null);
    const fresh = newKey(32);
    try {
      await api(apiUrl, "/v1/settings", { method: "PUT", json: { set: { GITHUB_WEBHOOK_SECRET: fresh } } });
      setSecret(fresh);
      setCopied(null);
    } catch (e) {
      setError(errorText(e));
    }
  }

  const make = admin ? (
    <button type="button" className="btn" onClick={() => void renew()}>{t("Make a new secret", "Neues Secret erzeugen")}</button>
  ) : null;
  const shown = secret && (
    <div className="stack" role="status">
      <code style={{ overflowWrap: "anywhere" }}>{secret}</code>
      <span className="small">{t("Copy it now, it is not shown again. It counts after a restart:", "Kopiere es jetzt, es wird nicht wieder angezeigt. Es gilt nach einem Neustart:")} <a href="/settings">{t("Settings", "Einstellungen")}</a></span>
      <div><button type="button" className="btn" onClick={() => void copy("secret", secret)}>{copied === "secret" ? t("Copied", "Kopiert") : t("Copy secret", "Secret kopieren")}</button></div>
    </div>
  );
  return (
    <details className="card" style={{ padding: 16 }}>
      <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>{t("Live updates with a webhook (optional)", "Live-Updates mit Webhook (optional)")}</summary>
      {webhook.enabled || secret ? (
        <div className="stack" style={{ marginTop: 8 }}>
          <p className="muted small" style={{ margin: 0 }}>
            {t("Without a webhook the data is as fresh as the last fetch. With one, GitHub sends changes right away. Add it on GitHub: Repository → Settings → Webhooks → Add webhook.", "Ohne Webhook sind die Daten so aktuell wie der letzte Abruf. Mit Webhook schickt GitHub Änderungen sofort. Eintragen bei GitHub: Repository → Settings → Webhooks → Add webhook.")}
          </p>
          <dl className="stack small" style={{ margin: 0 }}>
            <div><dt className="muted">Payload URL</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}><code>{webhook.url}</code></dd></div>
            <div><dt className="muted">Content type</dt><dd style={{ margin: 0 }}><code>application/json</code></dd></div>
            <div>
              <dt className="muted">Secret</dt>
              <dd style={{ margin: 0 }} className="stack">
                {shown || (
                  <>
                    <span>
                      {t("the value of", "der Wert von")} <code>GITHUB_WEBHOOK_SECRET</code>. {t("It is on the server only (quarterstack.env or your platform’s variables) and never shown here.", "Er steht nur auf dem Server (quarterstack.env oder die Variablen deiner Plattform) und wird hier nie angezeigt.")}{" "}
                      {admin ? t("If you cannot look it up there, make a new one:", "Wenn du dort nicht nachsehen kannst, erzeuge einen neuen:") : t("Ask an admin of this instance for it.", "Frag einen Admin dieser Instanz danach.")}
                    </span>
                    {make && <div>{make}</div>}
                  </>
                )}
              </dd>
            </div>
            <div><dt className="muted">Events</dt><dd style={{ margin: 0 }}>{t("“Let me select individual events”:", "„Let me select individual events“:")} <em>Issues</em>, <em>Pull requests</em>, <em>Repositories</em></dd></div>
          </dl>
          <div className="row">
            <button type="button" className="btn" onClick={() => void copy("url", webhook.url)}>{copied === "url" ? t("Copied", "Kopiert") : t("Copy address", "Adresse kopieren")}</button>
          </div>
          <p className="muted small" style={{ margin: 0 }}>{t("GitHub must be able to reach the address from the internet. The repository then shows “live” with the time of the last webhook.", "Die Adresse muss für GitHub aus dem Internet erreichbar sein. Danach erscheint am Repository „live“ mit der Zeit des letzten Webhooks.")}</p>
        </div>
      ) : (
        <div className="stack" style={{ marginTop: 8 }}>
          <p className="muted small" style={{ margin: 0 }}>{t("Webhooks are off: this instance’s configuration is missing", "Webhooks sind aus: In der Konfiguration dieser Instanz fehlt")} <code>GITHUB_WEBHOOK_SECRET</code>.</p>
          {make && <div>{make}</div>}
        </div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
    </details>
  );
}

function Picker({ apiUrl, connection, areas, onDone, onError }: { apiUrl: string; connection: GitHubConnection; areas: Area[]; onDone: (addedIds: string[]) => Promise<void>; onError: (text: string) => void }) {
  const [repos, setRepos] = useState<RemoteRepo[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [asProjects, setAsProjects] = useState(true);
  /** null: not chosen by hand yet, so the area named like the owner of the repositories is suggested. */
  const [area, setArea] = useState<string | null>(null);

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

  const owners = [...new Set([...chosen].map((n) => n.split("/")[0]!))];
  const owner = owners.length === 1 ? owners[0]! : null;
  const matching = owner ? areas.find((a) => sameName(a.name, owner)) : undefined;
  const areaId = area === NEW_AREA && (!owner || matching) ? (matching?.id ?? "") : (area ?? matching?.id ?? "");

  async function save() {
    setBusy(true);
    try {
      const r = await api<{ items: { id: string }[] }>(apiUrl, "/v1/github/repositories", { method: "POST", json: { connectionId: connection.id, fullNames: [...chosen] } });
      if (asProjects) {
        const target = areaId === NEW_AREA ? (await api<Area>(apiUrl, "/v1/areas", { method: "POST", json: { name: owner } })).id : areaId || null;
        await api(apiUrl, "/v1/github/projects", { method: "POST", json: { repositoryIds: r.items.map((x) => x.id), areaId: target } });
      }
      await onDone(r.items.map((x) => x.id));
    } catch (e) {
      onError(errorText(e));
      setBusy(false);
    }
  }

  if (!repos) return <p className="muted small" style={{ margin: 0 }}>{t("Loading repositories …", "Lade Repositories …")}</p>;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <input aria-label={t("Filter repositories", "Repositories filtern")} placeholder={t("Filter …", "Filtern …")} value={query} onChange={(e) => setQuery(e.target.value)} />
      {truncated && <p className="muted small" style={{ margin: 0 }}>{t("Only the first 1000 repositories are shown; more cannot be chosen here yet.", "Es werden nur die ersten 1000 Repositories gezeigt; weitere lassen sich hier noch nicht auswählen.")}</p>}
      <div style={{ maxHeight: 360, overflowY: "auto" }} className="stack">
        {groups.length === 0 && <p className="muted small" style={{ margin: 0 }}>{t("No matches.", "Keine Treffer.")}</p>}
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
                {r.private && <span className="chip">{t("private", "privat")}</span>}
                {r.archived && <span className="chip warn">{t("archived", "archiviert")}</span>}
                {r.trackedId && <span className="small muted">{t("chosen", "ausgewählt")}</span>}
              </label>
            ))}
          </div>
        ))}
      </div>
      {chosen.size > 0 && (
        <div className="row">
          <label className="row" style={{ minHeight: 44, gap: 10, flexWrap: "nowrap" }}>
            <input type="checkbox" checked={asProjects} onChange={(e) => setAsProjects(e.target.checked)} />
            <span>{chosen.size === 1 ? t("Also create a project for it", "Auch gleich als Projekt anlegen") : t("Also create a project for each", "Auch gleich je ein Projekt anlegen")}</span>
          </label>
          {asProjects && (
            <select style={{ flex: "1 1 200px", width: "auto", maxWidth: 320 }} aria-label={t("Area for the new projects", "Bereich für die neuen Projekte")} value={areaId} onChange={(e) => setArea(e.target.value)}>
              <option value="">{t("No area", "Ohne Bereich")}</option>
              {areas.map((a) => <option key={a.id} value={a.id}>{t(`Area ${a.name}`, `Bereich ${a.name}`)}</option>)}
              {owner && !matching && <option value={NEW_AREA}>{t(`New area “${owner}”`, `Neuer Bereich „${owner}“`)}</option>}
            </select>
          )}
        </div>
      )}
      <div className="row">
        <button type="button" className="btn pri" disabled={chosen.size === 0 || busy} onClick={() => void save()}>{chosen.size ? t(`Add ${chosen.size}`, `${chosen.size} übernehmen`) : t("Add", "Übernehmen")}</button>
        <button type="button" className="btn" onClick={() => void onDone([])}>{t("Close", "Schließen")}</button>
        {chosen.size >= MAX_AT_ONCE && <span className="small muted">{t(`At most ${MAX_AT_ONCE} at once.`, `Höchstens ${MAX_AT_ONCE} auf einmal.`)}</span>}
      </div>
    </div>
  );
}
