// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { api, ApiError } from "./api";
import { t } from "./i18n";
import { LanguageSwitch } from "./LanguageSwitch";

const STEPS = ["Setup-Code", t("Address and database", "Adresse und Datenbank"), "GitHub", t("Sign-in", "Anmeldung"), t("Check and save", "Prüfen und speichern")];
const LAST = STEPS.length - 1;

/** First-run wizard. Talks only to /api/v1/setup/*, which exists only while the instance is unconfigured. */
export function Setup({ apiUrl }: { apiUrl: string }) {
  const [step, setStep] = useState(0);
  const [token, setToken] = useState("");
  const [code, setCode] = useState("");
  const [publicUrl, setPublicUrl] = useState(location.origin);
  const [db, setDb] = useState<"sqlite" | "postgres">("sqlite");
  const [pgUrl, setPgUrl] = useState("");
  const [dbStatus, setDbStatus] = useState<string | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [methods, setMethods] = useState<("local" | "oidc" | "github")[]>(["local"]);
  const [oidc, setOidc] = useState({ issuer: "", clientId: "", clientSecret: "", displayName: "" });
  const [push, setPush] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const databaseUrl = db === "sqlite" ? "sqlite:///data/quarterdeck.db" : pgUrl;
  const headers = { "x-setup-token": token };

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
      const r = await api<{ token: string }>(apiUrl, "/v1/setup/unlock", { method: "POST", json: { code } });
      setToken(r.token);
      setStep(1);
    });

  const testDb = () =>
    run(async () => {
      const r = await api<{ ok: boolean; dialect?: string; error?: string }>(apiUrl, "/v1/setup/test/db", { method: "POST", json: { databaseUrl }, headers });
      setDbStatus(r.ok ? t(`${r.dialect} reachable`, `${r.dialect} erreichbar`) : null);
      if (!r.ok) throw new Error(r.error ?? t("Connection failed", "Verbindung fehlgeschlagen"));
    });

  const complete = () =>
    run(async () => {
      await api(apiUrl, "/v1/setup/complete", {
        method: "POST",
        headers,
        json: {
          publicUrl,
          databaseUrl,
          ...(clientId && { github: { mode: "oauth", clientId, clientSecret } }),
          ...(push && { push: true }),
          auth: { methods, ...(methods.includes("oidc") && { oidc: { ...oidc, displayName: oidc.displayName || undefined } }) },
        },
      });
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

  // GitHub is optional here; it can be connected later in the settings.
  const oidcComplete = !methods.includes("oidc") || (!!oidc.issuer && !!oidc.clientId && !!oidc.clientSecret);
  const githubOk = !methods.includes("github") || !!clientId;
  const canNext = [code.length >= 12, db === "sqlite" || !!dbStatus, !!clientId === !!clientSecret, methods.length > 0 && oidcComplete && githubOk, true][step];
  const toggle = (m: "local" | "oidc" | "github") => setMethods(methods.includes(m) ? methods.filter((x) => x !== m) : [...methods, m]);

  return (
    <div className="wizard">
      <div className="brand"><span className="logo">q/</span>Quarterdeck<span className="chip" style={{ marginLeft: "auto" }}>{t("Setup", "Einrichtung")}</span></div>
      <LanguageSwitch />
      <div className="stack" style={{ gap: 8 }}>
        <div className="small muted">{t("Step", "Schritt")} {step + 1} {t("of", "von")} {STEPS.length} · {STEPS[step]}</div>
        <div className="progress" aria-hidden="true"><div style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
      </div>

      {step === 0 && (
        <section className="stack">
          <h1>{t("This instance is not set up yet", t("This instance is not set up yet", "Diese Instanz ist noch nicht eingerichtet"))}</h1>
          <p className="muted" style={{ margin: 0 }}>{t("Enter the setup code so that only you can set it up.", t("Enter the setup code so that only you can set it up.", "Gib den Setup-Code ein, damit nur du sie einrichten kannst."))}</p>
          <div className="field"><label htmlFor="code">Setup-Code</label><input id="code" className="mono" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX" /></div>
          <div className="small muted">{t("It is in the container’s log:", t("It is in the container’s log:", "Steht im Log des Containers:"))}</div>
          <div className="code">docker compose logs quarterdeck | grep "Setup-Code"</div>
        </section>
      )}

      {step === 1 && (
        <section className="stack">
          <h1>{t("Where does Quarterdeck run?", t("Where does Quarterdeck run?", "Wo läuft Quarterdeck?"))}</h1>
          <div className="field"><label htmlFor="url">{t("Public address", t("Public address", "Öffentliche Adresse"))}</label><input id="url" className="mono" value={publicUrl} onChange={(e) => setPublicUrl(e.target.value)} /></div>
          <div className="field">
            <label>{t("Database", t("Database", "Datenbank"))}</label>
            <button type="button" className="opt" aria-pressed={db === "sqlite"} onClick={() => setDb("sqlite")}><span><b>SQLite</b> <span className="chip">{t("recommended to start", t("recommended to start", "empfohlen zum Start"))}</span><br /><span className="small muted">{t("One file in the volume. Can be moved to PostgreSQL later by export and import.", t("One file in the volume. Can be moved to PostgreSQL later by export and import.", "Eine Datei im Volume. Später per Export und Import auf PostgreSQL umziehbar."))}</span></span></button>
            <button type="button" className="opt" aria-pressed={db === "postgres"} onClick={() => { setDb("postgres"); setDbStatus(null); }}><span><b>PostgreSQL</b><br /><span className="small muted">{t("Your own server or managed, for example Neon.", t("Your own server or managed, for example Neon.", "Eigener Server oder Managed, z. B. Neon."))}</span></span></button>
          </div>
          {db === "postgres" && (
            <>
              <div className="field"><label htmlFor="pg">{t("Connection URL", t("Connection URL", "Verbindungs-URL"))}</label><input id="pg" className="mono" type="password" value={pgUrl} onChange={(e) => { setPgUrl(e.target.value); setDbStatus(null); }} placeholder="postgres://user:pass@host:5432/quarterdeck" /></div>
              <div className="row"><button type="button" className="btn" disabled={busy || !pgUrl} onClick={testDb}>{t("Test connection", t("Test connection", "Verbindung testen"))}</button>{dbStatus && <span className="chip ok">{dbStatus}</span>}</div>
            </>
          )}
          <div className="small muted">{t("Session secret, encryption key and webhook secret are generated automatically.", t("Session secret, encryption key and webhook secret are generated automatically.", "Session-Secret, Encryption-Key und Webhook-Secret werden automatisch erzeugt."))}</div>
        </section>
      )}

      {step === 2 && (
        <section className="stack">
          <h1>{t("Connect GitHub", t("Connect GitHub", "GitHub verbinden"))}</h1>
          <p className="muted" style={{ margin: 0 }}>{t("Optional: create an OAuth app and copy client ID and secret here. You can also connect GitHub later in the settings.", t("Optional: create an OAuth app and copy client ID and secret here. You can also connect GitHub later in the settings.", "Optional: Lege eine OAuth-App an und kopiere Client-ID und Secret hierher. Du kannst GitHub auch später in den Einstellungen verbinden."))}</p>
          <div className="small">{t("At", "Unter")} <a href="https://github.com/settings/applications/new" target="_blank" rel="noreferrer">github.com/settings/applications/new</a> {t("enter:", "eintragen:")}</div>
          <div className="code">{`Homepage URL   ${publicUrl}\nCallback URL   ${publicUrl}/api/v1/github/callback`}</div>
          <div className="field"><label htmlFor="cid">Client-ID</label><input id="cid" className="mono" value={clientId} onChange={(e) => setClientId(e.target.value)} /></div>
          <div className="field"><label htmlFor="cs">Client-Secret</label><input id="cs" className="mono" type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} /></div>
        </section>
      )}

      {step === 3 && (
        <section className="stack">
          <h1>{t("How do people sign in?", t("How do people sign in?", "Wie meldet man sich an?"))}</h1>
          <p className="muted" style={{ margin: 0 }}>{t("Choose one or more methods. You can change this later in the settings.", t("Choose one or more methods. You can change this later in the settings.", "Wähle eine oder mehrere Methoden. Später änderbar in den Einstellungen."))}</p>
          <button type="button" className="opt" aria-pressed={methods.includes("local")} onClick={() => toggle("local")}><span><b>{t("E-mail and password", t("E-mail and password", "E-Mail und Passwort"))}</b><br /><span className="small muted">{t("Built in, no external service.", t("Built in, no external service.", "Eingebaut, ohne externen Dienst."))}</span></span></button>
          <button type="button" className="opt" aria-pressed={methods.includes("oidc")} onClick={() => toggle("oidc")}><span><b>OpenID Connect (SSO)</b><br /><span className="small muted">{t("Keycloak, Authentik, Auth0, Microsoft Entra, Google, Supabase Auth and others.", t("Keycloak, Authentik, Auth0, Microsoft Entra, Google, Supabase Auth and others.", "Keycloak, Authentik, Auth0, Microsoft Entra, Google, Supabase Auth und andere."))}</span></span></button>
          {methods.includes("oidc") && (
            <div className="card stack" style={{ padding: 16 }}>
              <div className="small">{t("Enter this redirect URI at the provider:", t("Enter this redirect URI at the provider:", "Redirect-URI beim Anbieter eintragen:"))}</div>
              <div className="code">{`${publicUrl}/api/v1/auth/oidc/callback`}</div>
              <div className="field"><label htmlFor="oi">Issuer-URL</label><input id="oi" className="mono" placeholder="https://id.example.org/realms/main" value={oidc.issuer} onChange={(e) => setOidc({ ...oidc, issuer: e.target.value })} /></div>
              <div className="field"><label htmlFor="oc">Client-ID</label><input id="oc" className="mono" value={oidc.clientId} onChange={(e) => setOidc({ ...oidc, clientId: e.target.value })} /></div>
              <div className="field"><label htmlFor="os">Client-Secret</label><input id="os" className="mono" type="password" value={oidc.clientSecret} onChange={(e) => setOidc({ ...oidc, clientSecret: e.target.value })} /></div>
              <div className="field"><label htmlFor="od">{t("Name on the button (optional)", t("Name on the button (optional)", "Name auf dem Button (optional)"))}</label><input id="od" placeholder="Single Sign-On" value={oidc.displayName} onChange={(e) => setOidc({ ...oidc, displayName: e.target.value })} /></div>
            </div>
          )}
          <button type="button" className="opt" aria-pressed={methods.includes("github")} onClick={() => toggle("github")} disabled={!clientId}><span><b>{t("Sign in with GitHub", t("Sign in with GitHub", "Mit GitHub anmelden"))}</b><br /><span className="small muted">{clientId ? t("Uses the GitHub app from the previous step.", "Nutzt die GitHub-App aus dem vorigen Schritt.") : t("First enter an app in the GitHub step.", "Erst im Schritt GitHub eine App eintragen.")}</span></span></button>
        </section>
      )}

      {step === LAST && (
        <section className="stack">
          <h1>{done ? t("Saved", "Gespeichert") : t("All set", "Alles bereit")}</h1>
          <div className="card">
            {[[t("Address", "Adresse"), publicUrl], [t("Database", "Datenbank"), db === "sqlite" ? "SQLite" : "PostgreSQL"], ["GitHub", clientId ? t(`OAuth app ${clientId}`, `OAuth-App ${clientId}`) : t("later in the settings", "später in den Einstellungen")], [t("Sign-in", "Anmeldung"), methods.map((m) => ({ local: t("E-mail", "E-Mail"), oidc: "SSO", github: "GitHub" })[m]).join(", ")], [t("Push in the browser", "Push im Browser"), push ? t("on, keys are generated", "an, Schlüssel werden erzeugt") : t("off", "aus")]].map(([k, v]) => (
              <div key={k} className="row" style={{ padding: "12px 16px", borderTop: "1px solid var(--line)", justifyContent: "space-between" }}><span>{k}</span><span className="small muted mono">{v}</span></div>
            ))}
          </div>
          {!done && (
            <button type="button" className="opt" aria-pressed={push} onClick={() => setPush(!push)}><span><b>{t("Push messages in the browser", t("Push messages in the browser", "Push-Nachrichten im Browser"))}</b><br /><span className="small muted">{t("Optional. Messages even with the app closed. Needs an https address (localhost works too). Quarterdeck generates the keys itself.", t("Optional. Messages even with the app closed. Needs an https address (localhost works too). Quarterdeck generates the keys itself.", "Optional. Meldungen auch bei geschlossener App. Braucht eine https-Adresse (localhost geht auch). Die Schlüssel erzeugt Quarterdeck selbst."))}</span></span></button>
          )}
          <div className="small muted">{done ? t("Quarterdeck restarts and reloads this page in a moment.", "Quarterdeck startet neu und lädt diese Seite gleich neu.") : t("Written to quarterdeck.env (mode 600). Secrets never appear in the browser.", "Wird nach quarterdeck.env geschrieben (Rechte 600). Secrets erscheinen nie im Browser.")}</div>
        </section>
      )}

      {error && <div className="error" role="alert">{error}</div>}

      <div className="row" style={{ justifyContent: "space-between" }}>
        <button type="button" className="btn" disabled={step <= 1 || busy || done} onClick={() => setStep(step - 1)}>{t("Back", t("Back", "Zurück"))}</button>
        {step === 0 && <button type="button" className="btn pri" disabled={!canNext || busy} onClick={unlock}>{t("Next", t("Next", "Weiter"))}</button>}
        {step > 0 && step < LAST && <button type="button" className="btn pri" disabled={!canNext || busy} onClick={() => setStep(step + 1)}>{t("Next", t("Next", "Weiter"))}</button>}
        {step === LAST && <button type="button" className="btn pri" disabled={busy || done} onClick={complete}>{t("Save and restart", t("Save and restart", "Speichern und neu starten"))}</button>}
      </div>
    </div>
  );
}
