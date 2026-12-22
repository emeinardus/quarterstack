// SPDX-License-Identifier: AGPL-3.0-only
import { useState, type FormEvent } from "react";
import { api, ApiError } from "./api";
import { t } from "./i18n";
import { FIRST_CODE } from "./Auth";
import { LanguageSwitch } from "./LanguageSwitch";

const STEPS = ["Setup-Code", t("Address and database", "Adresse und Datenbank"), "GitHub", t("Sign-in", "Anmeldung"), t("E-mail and reviews", "E-Mail und Reviews"), t("Check and save", "Prüfen und speichern")];
const LAST = STEPS.length - 1;

/** The same rule as for QD_PUBLIC_URL on the server. */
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
  const [sqlitePath, setSqlitePath] = useState("/data/quarterdeck.db");
  const [restarts, setRestarts] = useState(true);
  const [pgUrl, setPgUrl] = useState("");
  const [dbStatus, setDbStatus] = useState<string | null>(null);
  const [unencrypted, setUnencrypted] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [methods, setMethods] = useState<("local" | "oidc" | "github")[]>(["local"]);
  const [oidc, setOidc] = useState({ issuer: "", clientId: "", clientSecret: "", displayName: "" });
  const [push, setPush] = useState(false);
  const [app, setApp] = useState(false);
  const [appSlug, setAppSlug] = useState("");
  const [mail, setMail] = useState<{ driver: "log" | "smtp" | "postmark" | "resend"; from: string; secret: string }>({ driver: "log", from: "", secret: "" });
  const [claudeToken, setClaudeToken] = useState("");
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

  const complete = () =>
    run(async () => {
      const saved = await api<{ firstAccountCode: string | null }>(apiUrl, "/v1/setup/complete", {
        method: "POST",
        headers,
        json: {
          publicUrl: publicUrl.trim(),
          databaseUrl,
          ...(clientId && { github: app ? { mode: "app", clientId, clientSecret, ...(appSlug && { appSlug }) } : { mode: "oauth", clientId, clientSecret } }),
          ...(mail.driver !== "log" && { mail: { driver: mail.driver, from: mail.from, ...(mail.driver === "smtp" ? { smtpUrl: mail.secret } : { apiKey: mail.secret }) } }),
          ...(claudeToken && { claudeToken }),
          ...(push && { push: true }),
          auth: { methods, ...(methods.includes("oidc") && { oidc: { ...oidc, displayName: oidc.displayName || undefined } }) },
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

  // GitHub is optional here; it can be connected later in the settings.
  const oidcComplete = !methods.includes("oidc") || (!!oidc.issuer && !!oidc.clientId && !!oidc.clientSecret);
  const githubOk = !methods.includes("github") || !!clientId;
  const canNext = [code.length >= 12, isAddress(publicUrl) && (db === "sqlite" ? sqlitePath.trim().startsWith("/") : !!dbStatus), !!clientId === !!clientSecret, methods.length > 0 && oidcComplete && githubOk, mail.driver === "log" || (!!mail.from && !!mail.secret), true][step];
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
    else if (step === LAST) void complete();
    else go(step + 1);
  }
  const toggle = (m: "local" | "oidc" | "github") => setMethods(methods.includes(m) ? methods.filter((x) => x !== m) : [...methods, m]);

  return (
    <form className="wizard" onSubmit={submit} noValidate>
      <div className="brand"><span className="logo">q/</span>Quarterdeck<span className="chip" style={{ marginLeft: "auto" }}>{t("Setup", "Einrichtung")}</span></div>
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
          <div className="code">docker compose logs quarterdeck | grep "Setup-Code"</div>
        </section>
      )}

      {step === 1 && (
        <section className="stack">
          <h1>{t("Where does Quarterdeck run?", "Wo läuft Quarterdeck?")}</h1>
          <div className="field"><label htmlFor="url">{t("Public address", "Öffentliche Adresse")}</label><input id="url" className="mono" value={publicUrl} aria-invalid={!isAddress(publicUrl)} aria-describedby="url-help" onChange={(e) => setPublicUrl(e.target.value)} />{isLocal(publicUrl) && <span className="small muted">{t("Links in e-mails and the GitHub sign-in use this address. If you also want to use Quarterdeck from your phone, enter this computer’s address in the network or your domain.", "Links in E-Mails und die GitHub-Anmeldung nutzen diese Adresse. Willst du Quarterdeck auch am Handy nutzen, trage die Adresse dieses Rechners im Netzwerk oder deine Domain ein.")}</span>}{!isAddress(publicUrl) && <span id="url-help" className="small error" role="alert">{t("An address starts with http:// or https://, for example https://quarterdeck.example.org", "Eine Adresse beginnt mit http:// oder https://, zum Beispiel https://quarterdeck.example.org")}</span>}</div>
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
              <div className="field"><label htmlFor="pg">{t("Connection URL", "Verbindungs-URL")}</label><input id="pg" className="mono" type="password" value={pgUrl} onChange={(e) => { setPgUrl(e.target.value); setDbStatus(null); }} placeholder="postgres://user:pass@host:5432/quarterdeck" /><span className="small muted">{t("The PostgreSQL container from compose.yaml:", "Der PostgreSQL-Container aus compose.yaml:")} <code>{"postgres://quarterdeck:<password>@postgres:5432/quarterdeck"}</code></span></div>
              <div className="row"><button type="button" className="btn" disabled={busy || !pgUrl} onClick={testDb}>{t("Test connection", "Verbindung testen")}</button>{dbStatus && <span className="chip ok">{dbStatus}</span>}</div>
              {dbStatus && unencrypted && <p className="warn-text small" role="alert">{t("This connection is not encrypted. Add ?sslmode=require to the link, unless both machines share a private network.", "Diese Verbindung ist nicht verschlüsselt. Hänge ?sslmode=require an den Link an, außer beide Rechner liegen im selben privaten Netz.")}</p>}
            </>
          )}
          <div className="small muted">{t("Session secret, encryption key and webhook secret are generated automatically.", "Session-Secret, Encryption-Key und Webhook-Secret werden automatisch erzeugt.")}</div>
        </section>
      )}

      {step === 2 && (
        <section className="stack">
          <h1>{t("Connect GitHub", "GitHub verbinden")}</h1>
          <p className="muted" style={{ margin: 0 }}>{t("Optional: create an OAuth app and copy client ID and secret here. Skip this if you like: the GitHub page guides you through it later.", "Optional: Lege eine OAuth-App an und kopiere Client-ID und Secret hierher. Du kannst das überspringen: Die GitHub-Seite führt dich später hindurch.")}</p>
          <div className="row" role="group" aria-label={t("Kind of app", "Art der App")}>
            <button type="button" className={app ? "btn" : "btn pri"} aria-pressed={!app} onClick={() => setApp(false)}>OAuth App</button>
            <button type="button" className={app ? "btn pri" : "btn"} aria-pressed={app} onClick={() => setApp(true)}>GitHub App</button>
          </div>
          {app && <div className="field"><label htmlFor="slug">{t("Name in the app’s address (optional)", "Name in der Adresse der App (optional)")}</label><input id="slug" className="mono" placeholder="my-quarterdeck" value={appSlug} onChange={(e) => setAppSlug(e.target.value)} /></div>}
          <div className="small">{t("At", "Unter")} <a href={app ? "https://github.com/settings/apps/new" : "https://github.com/settings/applications/new"} target="_blank" rel="noreferrer">{app ? "github.com/settings/apps/new" : "github.com/settings/applications/new"}</a> {t("enter:", "eintragen:")}</div>
          <div className="code">{`Homepage URL   ${base}\nCallback URL   ${base}/api/v1/auth/github/callback`}</div>
          <div className="field"><label htmlFor="cid">Client-ID</label><input id="cid" className="mono" value={clientId} onChange={(e) => setClientId(e.target.value)} /></div>
          <div className="field"><label htmlFor="cs">Client-Secret</label><input id="cs" className="mono" type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} /></div>
        </section>
      )}

      {step === 3 && (
        <section className="stack">
          <h1>{t("How do people sign in?", "Wie meldet man sich an?")}</h1>
          <p className="muted" style={{ margin: 0 }}>{t("Choose one or more methods. You can change this later in the settings.", "Wähle eine oder mehrere Methoden. Später änderbar in den Einstellungen.")}</p>
          <button type="button" className="opt" aria-pressed={methods.includes("local")} onClick={() => toggle("local")}><span><b>{t("E-mail and password", "E-Mail und Passwort")}</b><br /><span className="small muted">{t("Built in, no external service.", "Eingebaut, ohne externen Dienst.")}</span></span></button>
          <button type="button" className="opt" aria-pressed={methods.includes("oidc")} onClick={() => toggle("oidc")}><span><b>OpenID Connect (SSO)</b><br /><span className="small muted">{t("Keycloak, Authentik, Auth0, Microsoft Entra, Google, Supabase Auth and others.", "Keycloak, Authentik, Auth0, Microsoft Entra, Google, Supabase Auth und andere.")}</span></span></button>
          {methods.includes("oidc") && (
            <div className="card stack" style={{ padding: 16 }}>
              <div className="small">{t("Enter this redirect URI at the provider:", "Redirect-URI beim Anbieter eintragen:")}</div>
              <div className="code">{`${base}/api/v1/auth/oidc/callback`}</div>
              <div className="field"><label htmlFor="oi">Issuer-URL</label><input id="oi" className="mono" placeholder="https://id.example.org/realms/main" value={oidc.issuer} onChange={(e) => setOidc({ ...oidc, issuer: e.target.value })} /></div>
              <div className="field"><label htmlFor="oc">Client-ID</label><input id="oc" className="mono" value={oidc.clientId} onChange={(e) => setOidc({ ...oidc, clientId: e.target.value })} /></div>
              <div className="field"><label htmlFor="os">Client-Secret</label><input id="os" className="mono" type="password" value={oidc.clientSecret} onChange={(e) => setOidc({ ...oidc, clientSecret: e.target.value })} /></div>
              <div className="field"><label htmlFor="od">{t("Name on the button (optional)", "Name auf dem Button (optional)")}</label><input id="od" placeholder="Single Sign-On" value={oidc.displayName} onChange={(e) => setOidc({ ...oidc, displayName: e.target.value })} /></div>
            </div>
          )}
          <button type="button" className="opt" aria-pressed={methods.includes("github")} onClick={() => toggle("github")} disabled={!clientId}><span><b>{t("Sign in with GitHub", "Mit GitHub anmelden")}</b><br /><span className="small muted">{clientId ? t("Uses the GitHub app from the previous step.", "Nutzt die GitHub-App aus dem vorigen Schritt.") : t("First enter an app in the GitHub step.", "Erst im Schritt GitHub eine App eintragen.")}</span></span></button>
        </section>
      )}

      {step === 4 && (
        <section className="stack">
          <h1>{t("E-mail and reviews", "E-Mail und Reviews")}</h1>
          <p className="muted" style={{ margin: 0 }}>{t("Both are optional and can be set later in the settings.", "Beides ist optional und später in den Einstellungen änderbar.")}</p>
          <div className="field">
            <label htmlFor="md">{t("How are e-mails sent?", "Wie werden E-Mails versendet?")}</label>
            <select id="md" value={mail.driver} onChange={(e) => setMail({ ...mail, driver: e.target.value as typeof mail.driver, secret: "" })}>
              <option value="log">{t("Not at all for now", "Vorerst gar nicht")}</option>
              <option value="smtp">SMTP</option>
              <option value="postmark">Postmark</option>
              <option value="resend">Resend</option>
            </select>
          </div>
          {mail.driver !== "log" && (
            <>
              <div className="field"><label htmlFor="ms">{mail.driver === "smtp" ? t("SMTP address", "SMTP-Adresse") : t("API key", "API-Schlüssel")}</label><input id="ms" className="mono" type="password" placeholder={mail.driver === "smtp" ? "smtp://user:password@mail.example.org:587" : ""} value={mail.secret} onChange={(e) => setMail({ ...mail, secret: e.target.value })} /></div>
              <div className="field"><label htmlFor="mf">{t("Sender", "Absender")}</label><input id="mf" placeholder="Quarterdeck <qd@example.org>" value={mail.from} onChange={(e) => setMail({ ...mail, from: e.target.value })} /></div>
            </>
          )}
          <div className="field"><label htmlFor="ct">{t("Claude token for pull request reviews (optional)", "Claude-Token für Pull-Request-Reviews (optional)")}</label><input id="ct" className="mono" type="password" value={claudeToken} onChange={(e) => setClaudeToken(e.target.value)} /></div>
          <div className="small muted">{t("Get it with “claude setup-token”. Reviews then run in Docker containers: the server needs access to Docker and the runner image, see “Claude reviews” in the documentation.", "Erzeugt mit „claude setup-token“. Reviews laufen dann in Docker-Containern: Der Server braucht Zugriff auf Docker und das Runner-Image, siehe „Claude-Reviews“ in der Dokumentation.")}</div>
        </section>
      )}

      {step === LAST && (
        <section className="stack">
          <h1>{done ? t("Saved", "Gespeichert") : t("All set", "Alles bereit")}</h1>
          <div className="card">
            {[[t("Address", "Adresse"), publicUrl], [t("Database", "Datenbank"), db === "sqlite" ? "SQLite" : "PostgreSQL"], ["GitHub", clientId ? t(`OAuth app ${clientId}`, `OAuth-App ${clientId}`) : t("later", "später")], [t("Sign-in", "Anmeldung"), methods.map((m) => ({ local: t("E-mail", "E-Mail"), oidc: "SSO", github: "GitHub" })[m]).join(", ")], ["E-Mail", mail.driver === "log" ? t("later", "später") : mail.driver], ["Reviews", claudeToken ? "Claude" : t("off", "aus")], [t("Push in the browser", "Push im Browser"), push ? t("on, keys are generated", "an, Schlüssel werden erzeugt") : t("off", "aus")]].map(([k, v]) => (
              <div key={k} className="row" style={{ padding: "12px 16px", borderTop: "1px solid var(--line)", justifyContent: "space-between" }}><span>{k}</span><span className="small muted mono">{v}</span></div>
            ))}
          </div>
          {!done && (
            <button type="button" className="opt" aria-pressed={push} onClick={() => setPush(!push)}><span><b>{t("Push messages in the browser", "Push-Nachrichten im Browser")}</b><br /><span className="small muted">{t("Optional. Messages even with the app closed. Needs an https address (localhost works too). Quarterdeck generates the keys itself.", "Optional. Meldungen auch bei geschlossener App. Braucht eine https-Adresse (localhost geht auch). Die Schlüssel erzeugt Quarterdeck selbst.")}</span></span></button>
          )}
          <div className="small muted">{done ? (restarts ? t("Quarterdeck restarts and reloads this page in a moment.", "Quarterdeck startet neu und lädt diese Seite gleich neu.") : t("The server has stopped. Start it again the way you did before; this page then reloads by itself.", "Der Server ist beendet. Starte ihn wieder so wie zuvor; diese Seite lädt sich dann von selbst neu.")) : t("Written to quarterdeck.env (mode 600). Secrets never appear in the browser.", "Wird nach quarterdeck.env geschrieben (Rechte 600). Secrets erscheinen nie im Browser.")}</div>
        </section>
      )}

      {error && <div className="error" role="alert">{error}</div>}

      <div className="row" style={{ justifyContent: "space-between" }}>
        <button type="button" className="btn" disabled={step <= 1 || busy || done} onClick={() => go(step - 1)}>{t("Back", "Zurück")}</button>
        <button key={step === LAST ? "save" : "next"} type="submit" className="btn pri" disabled={!canNext || busy || done}>{step === LAST ? (restarts ? t("Save and restart", "Speichern und neu starten") : t("Save", "Speichern")) : t("Next", "Weiter")}</button>
      </div>
    </form>
  );
}
