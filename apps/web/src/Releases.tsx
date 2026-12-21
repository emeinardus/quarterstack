// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api, errorText, formatTimestamp, type ReleaseView, type RepoReleaseStatus, type TrackedRepo } from "./api";
import { locale, t } from "./i18n";

const BUMP: Record<string, string> = { major: "Major", minor: "Minor", patch: "Patch", initial: t("First release", "Erstes Release") };
const READ_AT_ONCE = 3;

/** Reads the status of every repository, a few at a time, so the page fills in while the rest loads. */
function useStatuses(apiUrl: string, repos: TrackedRepo[]) {
  const [statuses, setStatuses] = useState<Record<string, RepoReleaseStatus | { error: string }>>({});
  const generation = useRef(0);

  const loadOne = useCallback(
    async (id: string) => {
      try {
        const s = await api<RepoReleaseStatus>(apiUrl, `/v1/releases/repos/${id}`);
        setStatuses((all) => ({ ...all, [id]: s }));
      } catch (e) {
        setStatuses((all) => ({ ...all, [id]: { error: errorText(e) } }));
      }
    },
    [apiUrl],
  );

  useEffect(() => {
    const mine = ++generation.current;
    const queue = repos.filter((r) => !r.archived).map((r) => r.id);
    setStatuses({});
    const worker = async () => {
      while (queue.length && generation.current === mine) await loadOne(queue.shift()!);
    };
    void Promise.all(Array.from({ length: READ_AT_ONCE }, worker));
    return () => {
      generation.current++;
    };
  }, [repos, loadOne]);

  return { statuses, reload: loadOne };
}

const ownerOf = (fullName: string) => fullName.split("/")[0] ?? "";
const day = (iso: string | null) => (iso ? formatTimestamp(iso).split(",")[0] : "");

/** Releases of the repositories you track: what is new since the last one, a version to suggest, notes, draft or publish. */
export function Releases({ apiUrl }: { apiUrl: string }) {
  const [repos, setRepos] = useState<TrackedRepo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [org, setOrg] = useState("");
  const [onlyNew, setOnlyNew] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    api<{ items: TrackedRepo[] }>(apiUrl, "/v1/github/repositories")
      .then((r) => setRepos(r.items))
      .catch((e) => setError(errorText(e)));
  }, [apiUrl]);

  const { statuses, reload } = useStatuses(apiUrl, repos ?? []);
  const orgs = useMemo(() => [...new Set((repos ?? []).map((r) => ownerOf(r.fullName)))].sort((a, b) => a.localeCompare(b, locale, { sensitivity: "base" })), [repos]);
  const shown = useMemo(
    () =>
      (repos ?? [])
        .filter((r) => !r.archived && (!org || ownerOf(r.fullName) === org))
        .filter((r) => {
          if (!onlyNew) return true;
          const s = statuses[r.id];
          return !s || "error" in s || (s as RepoReleaseStatus).commitsSince > 0 || (s as RepoReleaseStatus).drafts.length > 0;
        })
        .sort((a, b) => a.fullName.localeCompare(b.fullName, locale, { sensitivity: "base" })),
    [repos, org, onlyNew, statuses],
  );

  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Releases</h1>
      {error && <div className="error" role="alert">{error}</div>}
      {repos && repos.filter((r) => !r.archived).length === 0 && <p className="muted">{t("No repositories chosen yet. Connect GitHub and choose repositories under “GitHub”.", t("No repositories chosen yet. Connect GitHub and choose repositories under “GitHub”.", "Noch keine Repositories ausgewählt. Verbinde GitHub und wähle Repositories unter „GitHub“."))}</p>}
      {repos && repos.length > 0 && (
        <div className="row">
          {orgs.length > 1 && (
            <select aria-label={t("Organisation", "Organisation")} value={org} onChange={(e) => setOrg(e.target.value)}>
              <option value="">{t("All accounts", t("All accounts", "Alle Konten"))}</option>
              {orgs.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          )}
          <button type="button" className="chip" aria-pressed={onlyNew} onClick={() => setOnlyNew(!onlyNew)}>{t("Only with new commits", t("Only with new commits", "Nur mit neuen Commits"))}</button>
        </div>
      )}
      {shown.map((r) => (
        <RepoCard key={r.id} apiUrl={apiUrl} repo={r} status={statuses[r.id]} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)} reload={() => reload(r.id)} />
      ))}
    </div>
  );
}

function RepoCard({ apiUrl, repo, status, open, onToggle, reload }: { apiUrl: string; repo: TrackedRepo; status?: RepoReleaseStatus | { error: string }; open: boolean; onToggle: () => void; reload: () => Promise<void> }) {
  const s = status && !("error" in status && !("repositoryId" in status)) ? (status as RepoReleaseStatus) : null;
  const failed = status && "error" in status && !("repositoryId" in status) ? status.error : s?.error ?? null;
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function publish(d: ReleaseView) {
    if (!confirm(t(`Publish draft “${d.name ?? d.tagName}” (${d.tagName}) on GitHub? The tag is created on “${d.targetCommitish}”.`, `Entwurf „${d.name ?? d.tagName}“ (${d.tagName}) auf GitHub veröffentlichen? Der Tag wird auf „${d.targetCommitish}“ angelegt.`))) return;
    setBusy(d.id);
    setMessage(null);
    try {
      await api(apiUrl, `/v1/releases/repos/${repo.id}/releases/${d.id}/publish`, { method: "POST", json: {}, headers: { "idempotency-key": crypto.randomUUID() } });
      await reload();
      setMessage(t(`${d.tagName} was published.`, `${d.tagName} wurde veröffentlicht.`));
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card editor stack">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <div style={{ minWidth: 0 }}>
          <strong style={{ overflowWrap: "anywhere" }}>{repo.fullName}</strong>
          {repo.private && <span className="chip" style={{ marginLeft: 8 }}>{t("private", t("private", "privat"))}</span>}
          <div className="small muted">
            {!status && t("Loading …", "Lädt …")}
            {failed && !s && t("not readable", "nicht lesbar")}
            {s && (s.latest ? t(`Last release ${s.latest.tagName} · ${day(s.latest.publishedAt)}`, `Letztes Release ${s.latest.tagName} · ${day(s.latest.publishedAt)}`) : t("No release yet", "Noch kein Release"))}
          </div>
        </div>
        {s && (
          <span className={`chip ${s.commitsSince > 0 ? "ok" : ""}`} style={{ flexShrink: 0 }}>
            {s.commitsSince === 0 ? t("nothing new", "nichts Neues") : `${s.commitsSince}${s.commitsTruncated ? "+" : ""} ${s.commitsSince === 1 ? "Commit" : "Commits"}`}
          </span>
        )}
      </div>
      {failed && <div className="error" role="alert">{failed}</div>}
      {message && <div className="small" role="status">{message}</div>}
      {s && s.suggestion.version && (
        <div className="small">
          {t("Suggestion:", "Vorschlag:")} <strong>{s.suggestion.version}</strong> <span className="muted">({BUMP[s.suggestion.bump]}{s.suggestion.counts.minor + s.suggestion.counts.major + s.suggestion.counts.patch > 0 ? `: ${s.suggestion.counts.major} breaking, ${s.suggestion.counts.minor} feat, ${s.suggestion.counts.patch} ${t("other", "sonstige")}` : ""})</span>
        </div>
      )}
      {s && s.suggestion.reason === "tag_not_a_version" && <div className="small muted">{t("The last tag is not a version number, enter the new version yourself.", t("The last tag is not a version number, enter the new version yourself.", "Der letzte Tag ist keine Versionsnummer, trage die neue Version selbst ein."))}</div>}
      {s && s.drafts.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <div className="small muted">{t("Drafts", t("Drafts", "Entwürfe"))}</div>
          {s.drafts.map((d) => (
            <div key={d.id} className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
              <a href={d.url} target="_blank" rel="noreferrer" style={{ overflowWrap: "anywhere" }}>{d.name ?? d.tagName} <span className="muted">({d.tagName})</span></a>
              <button type="button" className="btn" disabled={busy === d.id || repo.archived} onClick={() => void publish(d)}>{busy === d.id ? "…" : t("Publish", "Veröffentlichen")}</button>
            </div>
          ))}
        </div>
      )}
      {s && (
        <div className="row">
          <button type="button" className="btn pri" onClick={onToggle}>{open ? t("Close", "Schließen") : t("Prepare release", "Release vorbereiten")}</button>
        </div>
      )}
      {s && open && <ReleaseForm apiUrl={apiUrl} repo={repo} status={s} onDone={async (msg) => { setMessage(msg); onToggle(); await reload(); }} />}
      {s && s.commits.length > 0 && !open && (
        <details>
          <summary className="small muted">{t("Commits since the last release", t("Commits since the last release", "Commits seit dem letzten Release"))}</summary>
          <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {s.commits.slice(0, 15).map((c) => <li key={c.sha}><code>{c.sha}</code> {c.subject}</li>)}
          </ul>
        </details>
      )}
      {s && s.recent.length > 0 && !open && (
        <details>
          <summary className="small muted">{t("Recent releases", t("Recent releases", "Letzte Releases"))}</summary>
          <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {s.recent.map((r) => <li key={r.id}><a href={r.url} target="_blank" rel="noreferrer">{r.tagName}</a> <span className="muted">{day(r.publishedAt)}{r.prerelease ? t(" · pre-release", " · Vorabversion") : ""}</span></li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

function ReleaseForm({ apiUrl, repo, status, onDone }: { apiUrl: string; repo: TrackedRepo; status: RepoReleaseStatus; onDone: (message: string) => Promise<void> }) {
  const [tag, setTag] = useState(status.suggestion.version ?? "");
  const [target, setTarget] = useState(status.defaultBranch);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [pre, setPre] = useState(false);
  const [latest, setLatest] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"notes" | "draft" | "publish" | null>(null);
  // One key per form, so a double click or a retry of the same submission cannot create two releases.
  const key = useRef(crypto.randomUUID());

  async function notes() {
    setError(null);
    setBusy("notes");
    try {
      const n = await api<{ name: string; body: string }>(apiUrl, `/v1/releases/repos/${repo.id}/notes`, { method: "POST", json: { tagName: tag, targetCommitish: target } });
      setBody(n.body);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  async function submit(e: FormEvent, draft: boolean) {
    e.preventDefault();
    if (!draft && !confirm(t(`Publish release ${tag} on GitHub now? The tag is created on “${target}”.`, `Release ${tag} jetzt auf GitHub veröffentlichen? Der Tag wird auf „${target}“ angelegt.`))) return;
    setError(null);
    setBusy(draft ? "draft" : "publish");
    try {
      await api(apiUrl, `/v1/releases/repos/${repo.id}`, { method: "POST", json: { tagName: tag, targetCommitish: target, name: title || undefined, body, draft, prerelease: pre, makeLatest: latest }, headers: { "idempotency-key": key.current } });
      await onDone(draft ? t(`Draft ${tag} was saved on GitHub.`, `Entwurf ${tag} wurde auf GitHub gespeichert.`) : t(`${tag} was published.`, `${tag} wurde veröffentlicht.`));
    } catch (err) {
      setError(errorText(err));
      setBusy(null);
    }
  }

  return (
    <form className="stack" onSubmit={(e) => void submit(e, true)}>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="field">
        <label htmlFor={`tag-${repo.id}`}>{t("Tag / version", t("Tag / version", "Tag / Version"))}</label>
        <input id={`tag-${repo.id}`} value={tag} onChange={(e) => setTag(e.target.value)} placeholder="v1.2.0" required maxLength={100} autoCapitalize="off" autoCorrect="off" />
      </div>
      <div className="field">
        <label htmlFor={`target-${repo.id}`}>{t("Target branch", t("Target branch", "Ziel-Branch"))}</label>
        <input id={`target-${repo.id}`} value={target} onChange={(e) => setTarget(e.target.value)} required maxLength={200} autoCapitalize="off" autoCorrect="off" />
      </div>
      <div className="field">
        <label htmlFor={`title-${repo.id}`}>{t("Title (empty = tag)", t("Title (empty = tag)", "Titel (leer = Tag)"))}</label>
        <input id={`title-${repo.id}`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
      </div>
      <div className="field">
        <label htmlFor={`body-${repo.id}`}>{t("Release notes", t("Release notes", "Release Notes"))}</label>
        <textarea id={`body-${repo.id}`} className="body" style={{ minHeight: 160 }} value={body} onChange={(e) => setBody(e.target.value)} />
        <div className="row">
          <button type="button" className="btn" disabled={!tag || busy !== null} onClick={() => void notes()}>{busy === "notes" ? t("Generating …", "Erzeugt …") : t("Generate notes from GitHub", "Notes von GitHub erzeugen")}</button>
        </div>
      </div>
      <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={pre} onChange={(e) => { setPre(e.target.checked); if (e.target.checked) setLatest(false); }} /> {t("Pre-release", "Vorabversion")}</label>
      <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={latest && !pre} disabled={pre} onChange={(e) => setLatest(e.target.checked)} /> {t("Mark as latest release", "Als neuestes Release markieren")}</label>
      <div className="row">
        <button type="submit" className="btn" disabled={!tag || busy !== null}>{busy === "draft" ? t("Saving …", "Speichert …") : t("Save as draft", "Als Entwurf speichern")}</button>
        <button type="button" className="btn pri" disabled={!tag || busy !== null} onClick={(e) => void submit(e, false)}>{busy === "publish" ? t("Publishing …", "Veröffentlicht …") : t("Publish", "Veröffentlichen")}</button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>{t("Nothing happens on GitHub until you press one of the two buttons.", t("Nothing happens on GitHub until you press one of the two buttons.", "Es passiert nichts auf GitHub, bevor du einen der beiden Knöpfe drückst."))}</p>
    </form>
  );
}
