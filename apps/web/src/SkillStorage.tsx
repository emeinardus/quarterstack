// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, errorText, formatTimestamp, type RemoteRepo, type GitHubStatus, type SkillStorageView } from "./api";
import { Empty } from "./Empty";
import { t } from "./i18n";

const SHOWN = 30;

/** Repositories this account may write to; the ones that sound like skills first. */
export function storageChoices(repos: RemoteRepo[], filter: string): RemoteRepo[] {
  const q = filter.trim().toLowerCase();
  const likely = (r: RemoteRepo) => (/skill/i.test(r.name) ? 0 : 1);
  return repos
    .filter((r) => !r.archived && r.canWrite !== false && (q === "" || r.fullName.toLowerCase().includes(q)))
    .sort((a, b) => likely(a) - likely(b) || a.fullName.localeCompare(b.fullName));
}

/** The accounts a new repository can go to: the connected one and the organizations it can already write to. */
export function ownersOf(login: string, repos: RemoteRepo[]): string[] {
  const orgs = repos.filter((r) => r.ownerType === "Organization" && r.canWrite !== false).map((r) => r.owner);
  return [login, ...[...new Set(orgs)].sort((a, b) => a.localeCompare(b))];
}

/** Chooses or creates the repository the skills live in. The skills manager starts with this. */
export function ChooseSkillStorage({ apiUrl, view, onDone, onCancel }: { apiUrl: string; view: SkillStorageView; onDone: (v: SkillStorageView) => void; onCancel?: () => void }) {
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [account, setAccount] = useState("");
  const [repos, setRepos] = useState<RemoteRepo[] | null>(null);
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("skills");
  const [owner, setOwner] = useState("");
  const [isPrivate, setPrivate] = useState(true);
  const [busy, setBusy] = useState(false);
  // GitHub sends people back here with the reason when connecting did not work.
  const [error, setError] = useState<string | null>(() => new URLSearchParams(location.search).get("github_error"));

  useEffect(() => {
    api<GitHubStatus>(apiUrl, "/v1/github").then(
      (s) => {
        setStatus(s);
        setAccount(s.connections[0]?.id ?? "");
      },
      (e) => setError(errorText(e)),
    );
  }, [apiUrl]);

  useEffect(() => {
    if (!account) return;
    let current = true;
    setRepos(null);
    setPicked("");
    setOwner("");
    setError(null);
    api<{ items: RemoteRepo[] }>(apiUrl, `/v1/github/connections/${account}/available`).then(
      (r) => {
        if (!current) return;
        setRepos(r.items);
        if (storageChoices(r.items, "").length === 0) setCreating(true);
      },
      (e) => {
        if (!current) return;
        setRepos([]);
        setError(errorText(e));
      },
    );
    return () => {
      current = false;
    };
  }, [apiUrl, account]);

  const login = status?.connections.find((c) => c.id === account)?.login ?? "";
  const choices = useMemo(() => storageChoices(repos ?? [], filter), [repos, filter]);
  const owners = ownersOf(login, repos ?? []);

  async function send(path: string, json: object) {
    setBusy(true);
    setError(null);
    try {
      onDone(await api<SkillStorageView>(apiUrl, path, { method: "POST", json: { connectionId: account, ...json } }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!status) return error ? <div className="error" role="alert">{error}</div> : <p className="muted">{t("Loading …", "Lädt …")}</p>;
  if (status.connections.length === 0) {
    return (
      <div className="card">
        {error && <div className="error" role="alert">{error}</div>}
        <Empty
          text={t("Your skills live in a GitHub repository of yours. Connect GitHub first, then you choose one or create a new one here.", "Deine Skills liegen in einem GitHub-Repository von dir. Verbinde zuerst GitHub, dann wählst du hier eins aus oder legst ein neues an.")}
          href={status.configured ? `${apiUrl}/v1/github/connect?redirect=${encodeURIComponent(`${location.origin}/skills`)}` : "/github"}
          label={t("Connect GitHub", "GitHub verbinden")}
        />
      </div>
    );
  }

  return (
    <section className="card stack" style={{ padding: 16 }} aria-labelledby="skill-repo">
      <h2 id="skill-repo" style={{ margin: 0 }}>{view.connected ? t("Other repository", "Anderes Repository") : t("Where should your skills live?", "Wo sollen deine Skills liegen?")}</h2>
      <p className="muted" style={{ margin: 0 }}>
        {t("In a GitHub repository of yours. Every change here becomes a commit there, and what you change on GitHub shows up here.", "In einem GitHub-Repository von dir. Jede Änderung hier wird dort ein Commit, und was du auf GitHub änderst, erscheint hier.")}{" "}
        {view.connected
          ? t("Your skills are copied into the new repository; the old one stays as it is. If both have a skill of the same name, the new repository’s wins.", "Deine Skills werden in das neue Repository kopiert, das alte bleibt, wie es ist. Haben beide einen Skill mit demselben Namen, gilt der aus dem neuen.")
          : view.unsaved > 0 && t(`Your ${view.unsaved} existing skill(s) are copied into it.`, view.unsaved === 1 ? "Dein vorhandener Skill wird hineinkopiert." : `Deine ${view.unsaved} vorhandenen Skills werden hineinkopiert.`)}
      </p>
      {status.connections.length > 1 && (
        <label className="field"><span className="small muted">{t("GitHub account", "GitHub-Konto")}</span>
          <select value={account} onChange={(e) => setAccount(e.target.value)}>{status.connections.map((c) => <option key={c.id} value={c.id}>{c.login}</option>)}</select>
        </label>
      )}
      <div className="row" role="tablist">
        <button type="button" role="tab" className="chip" aria-selected={!creating} aria-pressed={!creating} onClick={() => setCreating(false)}>{t("Choose from the list", "Aus Liste wählen")}</button>
        <button type="button" role="tab" className="chip" aria-selected={creating} aria-pressed={creating} onClick={() => setCreating(true)}>{t("Create new", "Neu anlegen")}</button>
      </div>

      {!creating && (
        <>
          <input type="search" aria-label={t("Filter repositories", "Repositories filtern")} placeholder={t("Filter repositories …", "Repositories filtern …")} value={filter} onChange={(e) => setFilter(e.target.value)} />
          {!repos && <p className="muted" style={{ margin: 0 }}>{t("Loading …", "Lädt …")}</p>}
          {repos && choices.length === 0 && <p className="muted" style={{ margin: 0 }}>{filter ? t("Nothing found.", "Nichts gefunden.") : t("No repository this account may write to. Create a new one.", "Kein Repository, in das dieses Konto schreiben darf. Lege ein neues an.")}</p>}
          {choices.length > 0 && (
            <div role="radiogroup" aria-labelledby="skill-repo" style={{ maxHeight: 320, overflowY: "auto" }}>
              {choices.slice(0, SHOWN).map((r) => (
                <label key={r.id} className="row" style={{ minHeight: 44, flexWrap: "nowrap", cursor: "pointer" }}>
                  <input type="radio" name="skill-repo" checked={picked === r.fullName} onChange={() => setPicked(r.fullName)} />
                  <span style={{ overflowWrap: "anywhere", flex: 1 }}>{r.fullName}</span>
                  {!r.private && <span className="chip">{t("public", "öffentlich")}</span>}
                </label>
              ))}
              {choices.length > SHOWN && <p className="small muted">{t(`${choices.length - SHOWN} more; type to filter.`, `${choices.length - SHOWN} weitere, tippe zum Filtern.`)}</p>}
            </div>
          )}
          <button type="button" className="btn pri" disabled={busy || !picked} onClick={() => void send("/v1/skills/storage", { fullName: picked })}>{busy ? t("Connecting …", "Verbinde …") : t("Use this repository", "Dieses Repository verwenden")}</button>
        </>
      )}

      {creating && (
        <form className="stack" onSubmit={(e: FormEvent) => { e.preventDefault(); void send("/v1/skills/storage/repository", { name: name.trim(), private: isPrivate, ...(owner && owner !== login && { organization: owner }) }); }}>
          {owners.length > 1 && (
            <label className="field"><span className="small muted">{t("Owner", "Besitzer")}</span>
              <select value={owner || login} onChange={(e) => setOwner(e.target.value)}>{owners.map((o) => <option key={o} value={o}>{o}</option>)}</select>
            </label>
          )}
          <label className="field"><span className="small muted">{t("Name of the repository", "Name des Repositorys")}</span>
            <input className="mono" autoCapitalize="none" autoComplete="off" maxLength={100} value={name} onChange={(e) => setName(e.target.value.replace(/\s+/g, "-"))} />
          </label>
          <label className="row" style={{ minHeight: 44 }}><input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} /> {t("Private (only you and people you invite)", "Privat (nur du und wen du einlädst)")}</label>
          <button type="submit" className="btn pri" disabled={busy || !name.trim()}>{busy ? t("Creating …", "Lege an …") : t("Create on GitHub and use it", "Auf GitHub anlegen und verwenden")}</button>
          {status.mode === "app" && <p className="small muted" style={{ margin: 0 }}>{t("With a GitHub App this needs the permission “Administration: read and write”, and the app must be installed for all repositories. Otherwise create the repository on GitHub, add it to the app and choose it from the list.", "Mit einer GitHub App braucht das die Berechtigung „Administration: read and write“, und die App muss für alle Repositories installiert sein. Sonst lege das Repository auf GitHub an, füge es der App hinzu und wähle es aus der Liste.")}</p>}
        </form>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      {onCancel && <button type="button" className="btn" disabled={busy} onClick={onCancel}>{t("Cancel", "Abbrechen")}</button>}
    </section>
  );
}

/** Which repository it is, how fresh the copy is, and what could not be read. */
export function SkillStorageBar({ view, busy, onSync, onChange }: { view: SkillStorageView; busy: boolean; onSync: () => void; onChange: () => void }) {
  const s = view.storage!;
  return (
    <div className="card editor stack" style={{ gap: 8 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div style={{ minWidth: 0 }}>
          <a href={s.url} target="_blank" rel="noreferrer" style={{ textDecoration: "underline", overflowWrap: "anywhere" }}>{s.fullName}</a> {!s.private && <span className="chip">{t("public", "öffentlich")}</span>}
          <div className="small muted">{busy ? t("Comparing with GitHub …", "Vergleiche mit GitHub …") : s.checkedAt ? t(`As of ${formatTimestamp(s.checkedAt)}`, `Stand ${formatTimestamp(s.checkedAt)}`) : ""}</div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={onSync}>{t("Refresh", "Aktualisieren")}</button>
          <button type="button" className="btn" disabled={busy} onClick={onChange}>{t("Change", "Ändern")}</button>
        </div>
      </div>
      {s.error && <div className="error" role="alert">{s.error}</div>}
      {s.problems.length > 0 && (
        <details>
          <summary className="small" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>{t(`${s.problems.length} folder(s) in the repository cannot be used`, s.problems.length === 1 ? "1 Ordner im Repository ist nicht nutzbar" : `${s.problems.length} Ordner im Repository sind nicht nutzbar`)}</summary>
          <ul className="small stack" style={{ margin: 0, paddingLeft: 18, gap: 4 }}>{s.problems.map((p) => <li key={p.path + p.message}><span className="mono" style={{ overflowWrap: "anywhere" }}>{p.path}</span>: {p.message}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
