// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorText, formatTimestamp, type ReviewCandidate, type ReviewFinding, type ReviewRule, type ReviewRunView, type RunnerOverview, type SkillSummary } from "./api";
import { copyText, newKey } from "./browser";
import { Empty } from "./Empty";
import { t } from "./i18n";

const STEPS: Record<string, string> = {
  queued: t("waiting", "wartet"),
  reading: t("reading the changes", "liest die Änderungen"),
  fetching: t("fetching the code", "holt den Code"),
  reviewing: t("Claude is reviewing", "Claude prüft"),
  waiting_limit: t("waiting for the Claude limit", "wartet auf das Claude-Limit"),
};
const STATUS: Record<string, string> = { queued: t("waiting", "wartet"), running: t("running", "läuft"), done: t("done", "fertig"), failed: t("failed", "fehlgeschlagen"), posting: t("posting", "wird gepostet"), posted: t("posted", "gepostet") };
const SEVERITY: Record<ReviewFinding["severity"], string> = { blocker: "Blocker", hint: t("Hint", "Hinweis"), nit: t("Nit", "Kleinigkeit") };
const ACTIVE = (r: ReviewRunView | null) => !!r && (r.status === "queued" || r.status === "running" || r.status === "posting");
const short = (sha: string) => sha.slice(0, 7);

function markdown(run: ReviewRunView): string {
  const r = run.report;
  if (!r) return "";
  const lines = [t(`# Review of ${run.repoFullName}#${run.pullNumber} (${short(run.headSha)})`, `# Review von ${run.repoFullName}#${run.pullNumber} (${short(run.headSha)})`), "", r.summary];
  for (const f of r.findings) lines.push("", `## ${SEVERITY[f.severity]}${f.title ? `: ${f.title}` : ""}${f.path ? ` (${f.path}${f.line ? `:${f.line}` : ""})` : ""}`, "", f.text);
  return lines.join("\n") + "\n";
}

/** Claude reviews of open pull requests: start one with a click, read it, post it to GitHub when you want. */
export function Reviews({ apiUrl }: { apiUrl: string }) {
  const [tab, setTab] = useState<"pulls" | "rules">("pulls");
  const [runner, setRunner] = useState<RunnerOverview | null>(null);
  const [candidates, setCandidates] = useState<ReviewCandidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, c] = await Promise.all([api<RunnerOverview>(apiUrl, "/v1/reviews/runner"), api<{ items: ReviewCandidate[] }>(apiUrl, "/v1/reviews/candidates")]);
      setRunner(r);
      setCandidates(c.items);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [apiUrl]);

  useEffect(() => {
    void load();
  }, [load]);

  // While a review is waiting or running, look again every few seconds.
  const busy = (candidates ?? []).some((c) => ACTIVE(c.lastRun));
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void load(), 3000);
    return () => clearInterval(timer);
  }, [busy, load]);

  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Reviews</h1>
      {error && <div className="error" role="alert">{error}</div>}
      {runner && <RunnerNote runner={runner} />}
      {!(runner?.kind === "off" && candidates?.length === 0) && <><div className="row" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "pulls"} className="chip" aria-pressed={tab === "pulls"} onClick={() => setTab("pulls")}>{t("Pull requests", "Pull Requests")}</button>
        <button type="button" role="tab" aria-selected={tab === "rules"} className="chip" aria-pressed={tab === "rules"} onClick={() => setTab("rules")}>{t("Rules", "Regeln")}</button>
      </div>
      {tab === "pulls" && <Pulls apiUrl={apiUrl} candidates={candidates} runner={runner} reload={load} />}
      {tab === "rules" && <Rules apiUrl={apiUrl} />}</>}
    </div>
  );
}

function RunnerNote({ runner }: { runner: RunnerOverview }) {
  if (runner.kind === "off") return (
    <div className="card">
      <Empty text={runner.mayStart ? t("Claude checks pull requests with your own subscription. For that it needs a runner and your Claude token.", "Claude prüft Pull Requests mit deinem eigenen Abo. Dafür braucht es einen Runner und dein Claude-Token.") : t("Claude reviews are turned off here. An admin of this instance can set them up.", "Claude-Reviews sind hier ausgeschaltet. Ein Admin dieser Instanz kann sie einrichten.")} href={runner.mayStart ? "/settings?find=reviews" : undefined} />
    </div>
  );
  return (
    <div className="card editor small stack" style={{ gap: 4 }}>
      <div>
        <span className={`chip ${runner.ready ? "ok" : ""}`}>{runner.ready ? t("Runner ready", "Runner bereit") : t("Runner not ready", "Runner nicht bereit")}</span> <span className="muted">{runner.kind === "docker" ? "Docker" : t("local", "lokal")}{runner.version ? ` ${runner.version}` : ""}</span>
      </div>
      {!runner.mayStart && <div>{t("Only admins can start reviews here: they run with the Claude subscription of whoever runs this instance.", "Reviews starten hier nur Admins: Sie laufen mit dem Claude-Abo der Person, die diese Instanz betreibt.")}</div>}
      {!runner.ready && <div className="error" role="alert">{runner.detail}</div>}
      {runner.pausedUntil && <div role="status">{t(`The Claude limit is reached. Waiting reviews continue on their own from ${formatTimestamp(runner.pausedUntil)}.`, `Das Claude-Limit ist erreicht. Wartende Reviews laufen ab ${formatTimestamp(runner.pausedUntil)} von selbst weiter.`)}</div>}
      {(runner.running > 0 || runner.queued > 0) && <div className="muted">{runner.running} {t("running", "läuft")}, {runner.queued} {t("waiting", "wartet")}</div>}
    </div>
  );
}

function Pulls({ apiUrl, candidates, runner, reload }: { apiUrl: string; candidates: ReviewCandidate[] | null; runner: RunnerOverview | null; reload: () => Promise<void> }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!candidates) return <p className="muted">{t("Loading …", "Lädt …")}</p>;
  if (candidates.length === 0) return <div className="card"><Empty text={t("No open pull requests in your repositories.", "Keine offenen Pull Requests in deinen Repositories.")} href="/github" label={t("Choose repositories", "Repositories wählen")} /></div>;
  return (
    <div className="stack">
      {candidates.map((c) => (
        <PullCard key={`${c.repositoryId}#${c.number}`} apiUrl={apiUrl} c={c} canStart={!!runner && runner.kind !== "off" && runner.mayStart} open={open === `${c.repositoryId}#${c.number}`} onToggle={() => setOpen(open === `${c.repositoryId}#${c.number}` ? null : `${c.repositoryId}#${c.number}`)} reload={reload} />
      ))}
    </div>
  );
}

function PullCard({ apiUrl, c, canStart, open, onToggle, reload }: { apiUrl: string; c: ReviewCandidate; canStart: boolean; open: boolean; onToggle: () => void; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per commit, so a double click or a retry cannot start two reviews of the same state.
  const key = useRef({ sha: c.headSha, id: newKey() });
  if (key.current.sha !== c.headSha) key.current = { sha: c.headSha, id: newKey() };
  const run = c.lastRun;
  const current = !!run && !c.outdated;

  async function start() {
    setBusy(true);
    setError(null);
    try {
      await api(apiUrl, "/v1/reviews/runs", { method: "POST", json: { repositoryId: c.repositoryId, number: c.number }, headers: { "idempotency-key": key.current.id } });
      key.current.id = newKey(); // answered: the next click is a new request, for example after a failed review
      await reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const label = ACTIVE(run) && current ? t("running …", "läuft …") : run?.status === "failed" && current ? t("Try again", "Noch einmal") : c.outdated ? t("Review new state", "Neuen Stand prüfen") : t("Start review", "Review starten");
  return (
    <div className="card editor stack">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <div style={{ minWidth: 0 }}>
          <a href={c.url} target="_blank" rel="noreferrer" style={{ overflowWrap: "anywhere" }}><strong>{c.repoFullName}#{c.number}</strong> {c.title}</a>
          <div className="small muted">
            {c.author ?? t("unknown", "unbekannt")} · {c.headRef} → {c.baseRef}{c.draft ? t(" · draft", " · Entwurf") : ""}
          </div>
        </div>
        {run && <span className={`chip ${run.status === "failed" ? "" : "ok"}`} style={{ flexShrink: 0 }}>{STATUS[run.status]}</span>}
      </div>
      <div className="small muted">{c.rule ? `${t("Rule", "Regel")}: ${c.rule.name}${c.rule.autoPost ? t(" (posts on its own)", " (postet selbst)") : ""}` : t("No rule matches: default skill, nothing is posted automatically", "Keine Regel passt, Standard-Skill, nichts wird automatisch gepostet")}</div>
      {run && ACTIVE(run) && <div className="small" role="status">{STEPS[run.step ?? "queued"] ?? run.step}</div>}
      {run?.status === "failed" && run.error && <div className="error" role="alert">{run.error}</div>}
      {c.outdated && run && <div className="small muted">{t(`There are new commits: the last review is about ${short(run.headSha)}, the pull request is at ${short(c.headSha)}.`, `Es gibt neue Commits: die letzte Review betrifft ${short(run.headSha)}, der Pull Request steht bei ${short(c.headSha)}.`)}</div>}
      {error && <div className="error" role="alert">{error}</div>}
      <div className="row">
        {/* A finished review of this very commit exists: a second one would say the same. */}
        {(!current || run?.status === "failed" || ACTIVE(run)) && <button type="button" className="btn pri" disabled={!canStart || busy || (ACTIVE(run) && current)} onClick={() => void start()}>{busy ? t("Starting …", "Startet …") : label}</button>}
        {run?.report && <button type="button" className="btn" onClick={onToggle}>{open ? t("Close review", "Review schließen") : t("View review", "Review ansehen")}</button>}
      </div>
      {open && run?.report && <Report apiUrl={apiUrl} run={run} reload={reload} />}
    </div>
  );
}

function Report({ apiUrl, run, reload }: { apiUrl: string; run: ReviewRunView; reload: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const r = run.report!;
  const blockers = r.findings.filter((f) => f.severity === "blocker").length;

  async function post() {
    const what = run.requestChanges && blockers > 0 ? t("as “request changes”", "als „Änderungen anfordern“") : t("as a comment", "als Kommentar");
    if (!confirm(t(`Post the review ${what} to pull request #${run.pullNumber} of ${run.repoFullName}? Nothing is approved or merged.`, `Die Review ${what} in den Pull Request #${run.pullNumber} von ${run.repoFullName} posten? Es wird nichts genehmigt oder gemergt.`))) return;
    setBusy(true);
    setError(null);
    try {
      await api(apiUrl, `/v1/reviews/runs/${run.id}/post`, { method: "POST", json: {} });
      await reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await copyText(markdown(run));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(t("The browser refused to copy.", "Kopieren wurde vom Browser verweigert."));
    }
  }

  return (
    <div className="stack" style={{ borderTop: "1px solid var(--border, #ddd)", paddingTop: 12 }}>
      <div className="small muted">{t("State", "Stand")} {short(run.headSha)} · Skill {run.skillName ?? "Standard"}{run.skillVersion ? ` v${run.skillVersion}` : ""} · {r.findings.length} {t("findings, blockers among them:", "Befunde, davon Blocker:")} {blockers}</div>
      <p style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{r.summary}</p>
      {r.findings.map((f, i) => (
        <div key={i} className="stack" style={{ gap: 2 }}>
          <div><span className={`chip ${f.severity === "blocker" ? "" : "ok"}`}>{SEVERITY[f.severity]}</span> <strong>{f.title ?? ""}</strong></div>
          {f.path && <code className="small" style={{ overflowWrap: "anywhere" }}>{f.path}{f.line ? `:${f.line}` : ""}</code>}
          <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{f.text}</div>
        </div>
      ))}
      {run.error && <div className="error" role="alert">{run.error}</div>}
      {error && <div className="error" role="alert">{error}</div>}
      {run.status === "posted" ? (
        <div className="small" role="status">{t("Posted", "Gepostet")} {run.postedAt ? formatTimestamp(run.postedAt) : ""} ({run.postedEvent === "REQUEST_CHANGES" ? t("changes requested", "Änderungen angefordert") : t("comment", "Kommentar")}, {t("line comments:", "Zeilenkommentare:")} {run.postedComments ?? 0}). {run.postedUrl && <a href={run.postedUrl} target="_blank" rel="noreferrer">{t("View on GitHub", "Auf GitHub ansehen")}</a>}</div>
      ) : (
        <div className="row">
          <button type="button" className="btn pri" disabled={busy || run.status !== "done"} onClick={() => void post()}>{busy ? t("Posting …", "Postet …") : t("Post to the pull request", "In den Pull Request posten")}</button>
          <button type="button" className="btn" onClick={() => void copy()}>{copied ? t("Copied", "Kopiert") : t("Copy as Markdown", "Als Markdown kopieren")}</button>
        </div>
      )}
      {run.status !== "posted" && <p className="small muted" style={{ margin: 0 }}>{t("Nothing happens on GitHub before you post", "Es passiert nichts auf GitHub, bevor du postest")}{run.autoPost ? t(" (this rule however posts on its own as soon as a review is done)", " (diese Regel postet allerdings selbst, sobald eine Review fertig ist)") : ""}.</p>}
    </div>
  );
}

const EMPTY: Omit<ReviewRule, "id"> = { name: "", repoPattern: "*", basePattern: "*", skillId: null, active: true, autoPost: false, requestChanges: false };

function Rules({ apiUrl }: { apiUrl: string }) {
  const [rules, setRules] = useState<ReviewRule[] | null>(null);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [editing, setEditing] = useState<(Omit<ReviewRule, "id"> & { id?: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([api<{ items: ReviewRule[] }>(apiUrl, "/v1/reviews/rules"), api<{ items: SkillSummary[] }>(apiUrl, "/v1/skills")]);
      setRules(r.items);
      setSkills(s.items);
    } catch (e) {
      setError(errorText(e));
    }
  }, [apiUrl]);
  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    const { id, ...body } = editing;
    try {
      if (id) await api(apiUrl, `/v1/reviews/rules/${id}`, { method: "PATCH", json: body });
      else await api(apiUrl, "/v1/reviews/rules", { method: "POST", json: body });
      setEditing(null);
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function remove(r: ReviewRule) {
    if (!confirm(t(`Delete rule “${r.name}”? Reviews that already ran are kept.`, `Regel „${r.name}“ löschen? Bereits gelaufene Reviews bleiben erhalten.`))) return;
    try {
      await api(apiUrl, `/v1/reviews/rules/${r.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function toggle(r: ReviewRule) {
    try {
      await api(apiUrl, `/v1/reviews/rules/${r.id}`, { method: "PATCH", json: { active: !r.active } });
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const skillName = (id: string | null) => (id ? skills.find((s) => s.id === id)?.name ?? t("unknown skill", "unbekannter Skill") : t("Default skill", "Standard-Skill"));

  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>{t("A rule says for which repositories", "Eine Regel legt fest, für welche Repositories")} (<code>{t("owner/name", "besitzer/name")}</code>, <code>*</code> {t("as wildcard) and target branches a skill applies. The first matching active rule counts. Without a matching rule you can still review with one click, using the default skill.", "als Platzhalter) und Ziel-Branches ein Skill gilt. Die erste passende aktive Regel zählt. Ohne passende Regel kannst du trotzdem per Klick prüfen, mit dem Standard-Skill.")}</p>
      {error && <div className="error" role="alert">{error}</div>}
      {rules?.map((r) => (
        <div key={r.id} className="card editor stack" style={{ gap: 6 }}>
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
            <strong style={{ overflowWrap: "anywhere" }}>{r.name}</strong>
            <span className={`chip ${r.active ? "ok" : ""}`}>{r.active ? t("active", "aktiv") : t("off", "aus")}</span>
          </div>
          <div className="small muted" style={{ overflowWrap: "anywhere" }}>{r.repoPattern} → {r.basePattern} · {skillName(r.skillId)}{r.autoPost ? t(" · posts on its own", " · postet selbst") : ""}{r.requestChanges ? t(" · requests changes on blockers", " · fordert bei Blockern Änderungen an") : ""}</div>
          <div className="row">
            <button type="button" className="btn" onClick={() => setEditing(r)}>{t("Edit", "Bearbeiten")}</button>
            <button type="button" className="btn" onClick={() => void toggle(r)}>{r.active ? t("Turn off", "Ausschalten") : t("Turn on", "Einschalten")}</button>
            <button type="button" className="btn" onClick={() => void remove(r)}>{t("Delete", "Löschen")}</button>
          </div>
        </div>
      ))}
      {rules && rules.length === 0 && !editing && <p className="muted">{t("No rules yet.", "Noch keine Regeln.")}</p>}
      {!editing && <div className="row"><button type="button" className="btn pri" onClick={() => setEditing({ ...EMPTY })}>{t("Add rule", "Regel hinzufügen")}</button></div>}
      {editing && (
        <form className="card editor stack" onSubmit={(e) => void save(e)}>
          <div className="field">
            <label htmlFor="rule-name">{t("Name", "Name")}</label>
            <input id="rule-name" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required maxLength={80} />
          </div>
          <div className="field">
            <label htmlFor="rule-repo">{t("Repository pattern", "Repository-Muster")}</label>
            <input id="rule-repo" value={editing.repoPattern} onChange={(e) => setEditing({ ...editing, repoPattern: e.target.value })} required maxLength={200} autoCapitalize="off" autoCorrect="off" placeholder={t("owner/*", "besitzer/*")} />
          </div>
          <div className="field">
            <label htmlFor="rule-base">{t("Target branch pattern", "Ziel-Branch-Muster")}</label>
            <input id="rule-base" value={editing.basePattern} onChange={(e) => setEditing({ ...editing, basePattern: e.target.value })} required maxLength={200} autoCapitalize="off" autoCorrect="off" placeholder="main" />
          </div>
          <div className="field">
            <label htmlFor="rule-skill">Skill</label>
            <select id="rule-skill" value={editing.skillId ?? ""} onChange={(e) => setEditing({ ...editing, skillId: e.target.value || null })}>
              <option value="">{t("Default skill", "Standard-Skill")}</option>
              {skills.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <label className="row" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }}><input type="checkbox" style={{ marginTop: 3 }} checked={editing.active} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} /> {t("Active", "Aktiv")}</label>
          <label className="row" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }}><input type="checkbox" style={{ marginTop: 3 }} checked={editing.autoPost} onChange={(e) => setEditing({ ...editing, autoPost: e.target.checked })} /> {t("Post a finished review to the pull request right away", "Fertige Review sofort in den Pull Request posten")}</label>
          <label className="row" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }}><input type="checkbox" style={{ marginTop: 3 }} checked={editing.requestChanges} onChange={(e) => setEditing({ ...editing, requestChanges: e.target.checked })} /> {t("On blockers “request changes” instead of only commenting", "Bei Blockern „Änderungen anfordern“ statt nur zu kommentieren")}</label>
          <div className="row">
            <button type="submit" className="btn pri">{t("Save", "Speichern")}</button>
            <button type="button" className="btn" onClick={() => setEditing(null)}>{t("Cancel", "Abbrechen")}</button>
          </div>
        </form>
      )}
    </div>
  );
}
