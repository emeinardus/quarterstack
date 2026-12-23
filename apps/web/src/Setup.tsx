// SPDX-License-Identifier: AGPL-3.0-only
import { useState, type FormEvent } from "react";
import { api, ApiError } from "./api";
import { t } from "./i18n";
import { FIRST_CODE } from "./Auth";
import { RegisterApp } from "./GitHubApp";
import { LanguageSwitch } from "./LanguageSwitch";

const STEPS = ["Setup-Code", t("Address and database", "Adresse und Datenbank"), "GitHub"];
const LAST = STEPS.length - 1;

/** The same rule as for QS_PUBLIC_URL on the server. */
export function isAddress(value: string): boolean {
  try {
    return /^https?:\/\//i.test(value.trim()) && !!new URL(value.trim()).hostname;
  } catch {
    return false;
  }
}

/** An address that only this computer understands. */
export function isLocal(value: string): boolean {
  return isAddress(value) && /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i.test(new URL(value.trim()).hostname);
}

/** First-run wizard. Talks only to /api/v1/setup/*, which exists only while the instance is unconfigured. */
export function Setup({ apiUrl }: { apiUrl: string }) {
  const [step, setStep] = useState(0);
  const [token, setToken] = useState("");
  const [code, setCode] = useState("");
  const [publicUrl, setPublicUrl] = useState(location.origin);
  const [db, setDb] = useState<"sqlite" | "postgres">("sqlite");
  // The server knows where a file can live: /data in the Docker image, elsewhere next to its configuration.
  const [sqlitePath, setSqlitePath] = useState("/data/quarterstack.db");
  const [restarts, setRestarts] = useState(true);
  const [pgUrl, setPgUrl] = useState("");
  const [dbStatus, setDbStatus] = useState<string | null>(null);
  const [unencrypted, setUnencrypted] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [app, setApp] = useState(false);
  const [appSlug, setAppSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const databaseUrl = db === "sqlite" ? `sqlite://${sqlitePath.trim()}` : pgUrl;
  const headers = { "x-setup-token": token };
  const base = publicUrl.trim().replace(/\/+$/, "");

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? (e.detail ?? e.title) : String(e));
    } finally {
      setBusy(false);
    }
  }

  const unlock = () =>
    run(async () => {
      const r = await api<{ token: string; sqliteUrl: string; restarts: boolean }>(apiUrl, "/v1/setup/unlock", { method: "POST", json: { code } });
      setToken(r.token);
      setSqlitePath(r.sqliteUrl.replace(/^sqlite:\/\//, ""));
      setRestarts(r.restarts);
      setStep(1);
    });

  const testDb = () =>
    run(async () => {
      const r = await api<{ ok: boolean; dialect?: string; error?: string; unencrypted?: boolean }>(apiUrl, "/v1/setup/test/db", { method: "POST", json: { databaseUrl }, headers });
      setUnencrypted(Boolean(r.unencrypted));
      setDbStatus(r.ok ? t(`${r.dialect} reachable`, `${r.dialect} erreichbar`) : null);
      if (!r.ok) throw new Error(r.error ?? t("Connection failed", "Verbindung fehlgeschlagen"));
    });

  /** Everything else (mail, single sign-on, reviews) is set up where it is used. */
  const complete = (withGitHub: boolean) =>
    run(async () => {
      const github = { mode: app ? "app" : "oauth", clientId: clientId.trim(), clientSecret: clientSecret.trim(), ...(app && appSlug.trim() && { appSlug: appSlug.trim() }) };
      const saved = await api<{ firstAccountCode: string | null }>(apiUrl, "/v1/setup/complete", {
        method: "POST",
        headers,
        json: {
          publicUrl: publicUrl.trim(),
          databaseUrl,
          ...(withGitHub && { github }),
          auth: { methods: withGitHub ? ["local", "github"] : ["local"] },
          push: true, // makes the keys; nobody gets a message before switching it on for a device
        },
      });
      // The next page creates the first account and needs this code; this tab already proved that it may.
      if (saved.firstAccountCode) sessionStorage.setItem(FIRST_CODE, saved.firstAccountCode);
      setDone(true);
      // The server restarts in normal mode; reload once it answers again.
      const poll = setInterval(async () => {
        try {
          const meta = await fetch("/config.json", { cache: "no-store" }).then((r) => r.json());
          if (!meta.setupMode) {
            clearInterval(poll);
            location.reload();
          }
        } catch {
          /* still restarting */
        }
      }, 1500);
    });

  const canNext = [code.length >= 12, isAddress(publicUrl) && (db === "sqlite" ? sqlitePath.trim().startsWith("/") : !!dbStatus), !!clientId.trim() && !!clientSecret.trim()][step];
  /** What went wrong on one step says nothing about the next. */
  const go = (to: number) => {
    setError(null);
    setStep(to);
  };
  /** Enter does what the main button does; before a PostgreSQL address was tested, that is the test. */
  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || done) return;
    if (step === 1 && db === "postgres" && pgUrl && !dbStatus) void testDb();
    else if (!canNext) return;
    else if (step === 0) void unlock();
    else if (step === LAST) void complete(true);
    else go(step + 1);
  }

  return (
    <form className="wizard" onSubmit={submit} noValidate>
      <div className="brand"><span className="logo">q/</span>Quarterstack<span className="chip" style={{ marginLeft: "auto" }}>{t("Setup", "Einrichtung")}</span></div>
      <LanguageSwitch />
      <div className="stack" style={{ gap: 8 }}>
        <div className="small muted">{t("Step", "Schritt")} {step + 1} {t("of", "von")} {STEPS.length} · {STEPS[step]}</div>
        <div className="progress" aria-hidden="true"><div style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
      </div>

      {step === 0 && (
        <section className="stack">
          <h1>{t("This instance is not set up yet", "Diese Instanz ist noch nicht eingerichtet")}</h1>
          <p className="muted" style={{ margin: 0 }}>{t("Enter the setup code so that only you can set it up.", "Gib den Setup-Code ein, damit nur du sie einrichten kannst.")}</p>
          <div className="field"><label htmlFor="code">Setup-Code</label><input id="code" className="mono" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX" /></div>
          <div className="small muted">{t("It is in the container’s log:", "Steht im Log des Containers:")}</div>
          <div className="code">docker compose logs quarterstack | grep "Setup-Code"</div>
        </section>
      )}

      {step === 1 && (
        <section className="stack">
          <h1>{t("Where does Quarterstack run?", "Wo läuft Quarterstack?")}</h1>
          <div className="field"><label htmlFor="url">{t("Public address", "Öffentliche Adresse")}</label><input id="url" className="mono" value={publicUrl} aria-invalid={!isAddress(publicUrl)} aria-describedby="url-help" onChange={(e) => setPublicUrl(e.target.value)} />{isLocal(publicUrl) && <span className="small muted">{t("Links in e-mails and the GitHub sign-in use this address. If you also want to use Quarterstack from your phone, enter this computer’s address in the network or your domain.", "Links in E-Mails und die GitHub-Anmeldung nutzen diese Adresse. Willst du Quarterstack auch am Handy nutzen, trage die Adresse dieses Rechners im Netzwerk oder deine Domain ein.")}</span>}{!isAddress(publicUrl) && <span id="url-help" className="small error" role="alert">{t("An address starts with http:// or https://, for example https://quarterstack.example.org", "Eine Adresse beginnt mit http:// oder https://, zum Beispiel https://quarterstack.example.org")}</span>}</div>
          <div className="field">
            <label>{t("Database", "Datenbank")}</label>
            <button type="button" className="opt" aria-pressed={db === "sqlite"} onClick={() => setDb("sqlite")}><span><b>SQLite</b> <span className="chip">{t("recommended to start", "empfohlen zum Start")}</span><br /><span className="small muted">{t("One file in the volume. Can be moved to PostgreSQL later by export and import.", "Eine Datei im Volume. Später per Export und Import auf PostgreSQL umziehbar.")}</span></span></button>
            <button type="button" className="opt" aria-pressed={db === "postgres"} onClick={() => { setDb("postgres"); setDbStatus(null); }}><span><b>PostgreSQL</b><br /><span className="small muted">{t("Your own server or managed, for example Neon.", "Eigener Server oder Managed, z. B. Neon.")}</span></span></button>
          </div>
          {db === "sqlite" && (
            <div className="field"><label htmlFor="sq">{t("File on the server", "Datei auf dem Server")}</label><input id="sq" className="mono" value={sqlitePath} onChange={(e) => setSqlitePath(e.target.value)} /></div>
          )}
          {db === "postgres" && (
            <>
              <div className="field"><label htmlFor="pg">{t("Connection URL", "Verbindungs-URL")}</label><input id="pg" className="mono" type="password" value={pgUrl} onChange={(e) => { setPgUrl(e.target.value); setDbStatus(null); }} placeholder="postgres://user:pass@host:5432/quarterstack" /><span className="small muted">{t("The PostgreSQL container from compose.yaml:", "Der PostgreSQL-Container aus compose.yaml:")} <code>{"postgres://quarterstack:<password>@postgres:5432/quarterstack"}</code></span></div>
              <div className="row"><button type="button" className="btn" disabled={busy || !pgUrl} onClick={testDb}>{t("Test connection", "Verbindung testen")}</button>{dbStatus && <span className="chip ok">{dbStatus}</span>}</div>
              {dbStatus && unencrypted && <p className="warn-text small" role="alert">{t("This connection is not encrypted. Add ?sslmode=require to the link, unless both machines share a private network.", "Diese Verbindung ist nicht verschlüsselt. Hänge ?sslmode=require an den Link an, außer beide Rechner liegen im selben privaten Netz.")}</p>}
            </>
          )}
          <div className="small muted">{t("Session secret, encryption key and webhook secret are generated automatically.", "Session-Secret, Encryption-Key und Webhook-Secret werden automatisch erzeugt.")}</div>
        </section>
      )}

      {step === LAST && !done && (
        <section className="stack">
          <h1>{t("Connect GitHub", "GitHub verbinden")}</h1>
          <p className="muted" style={{ margin: 0 }}>{t("For pull requests, issues, reviews and releases, and to sign in with GitHub.", "Für Pull Requests, Issues, Reviews und Releases und zum Anmelden mit GitHub.")}</p>
          <RegisterApp mode={app ? "app" : "oauth"} registerUrl={`https://github.com/settings/${app ? "apps" : "applications"}/new`} homepageUrl={base} callbackUrl={`${base}/api/v1/auth/github/callback`} />
          <p className="muted" style={{ margin: 0 }}>{t("2. Enter what GitHub shows you.", "2. Trage ein, was GitHub dir anzeigt.")}</p>
          <div className="field"><label htmlFor="cid">Client ID</label><input id="cid" className="mono" autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} /></div>
          <div className="field"><label htmlFor="cs">Client secret</label><input id="cs" className="mono" type="password" autoComplete="off" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} /></div>
          <details>
            <summary className="small muted" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>{t("Use a GitHub App instead (finer permissions)", "Stattdessen eine GitHub App nutzen (feinere Rechte)")}</summary>
            <div className="stack">
              <label className="row" style={{ minHeight: 44 }}><input type="checkbox" checked={app} onChange={(e) => setApp(e.target.checked)} /> {t("It is a GitHub App", "Es ist eine GitHub App")}</label>
              {app && <div className="field"><label htmlFor="slug">{t("Name in the app’s address (optional)", "Name in der Adresse der App (optional)")}</label><input id="slug" className="mono" placeholder="my-quarterstack" value={appSlug} onChange={(e) => setAppSlug(e.target.value)} /></div>}
            </div>
          </details>
        </section>
      )}

      {done && (
        <section className="stack">
          <h1>{t("Saved", "Gespeichert")}</h1>
          <p className="muted" role="status" style={{ margin: 0 }}>{restarts ? t("Quarterstack restarts. In a moment you create your account here.", "Quarterstack startet neu. Gleich legst du hier dein Konto an.") : t("The server has stopped. Start it again the way you did before; this page then reloads by itself.", "Der Server ist beendet. Starte ihn wieder so wie zuvor; diese Seite lädt sich dann von selbst neu.")}</p>
        </section>
      )}

      {error && <div className="error" role="alert">{error}</div>}

      {!done && (
        <div className="row" style={{ justifyContent: "space-between" }}>
          {step === LAST ? <button type="button" className="btn" disabled={busy} onClick={() => go(step - 1)}>{t("Back", "Zurück")}</button> : <span />}
          <button key={step === LAST ? "save" : "next"} type="submit" className="btn pri" disabled={!canNext || busy}>{step === LAST ? t("Finish", "Fertigstellen") : t("Next", "Weiter")}</button>
        </div>
      )}
      {step === LAST && !done && <button type="button" className="btn" disabled={busy} onClick={() => void complete(false)}>{t("Finish without GitHub, connect it later", "Ohne GitHub fertigstellen, später verbinden")}</button>}
    </form>
  );
}
