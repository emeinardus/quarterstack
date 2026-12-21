// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { api, ApiError } from "./api";

const STEPS = ["Setup-Code", "Adresse und Datenbank", "GitHub", "Anmeldung", "Prüfen und speichern"] as const;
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
      setDbStatus(r.ok ? `${r.dialect} erreichbar` : null);
      if (!r.ok) throw new Error(r.error ?? "Verbindung fehlgeschlagen");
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
      <div className="brand"><span className="logo">q/</span>Quarterdeck<span className="chip" style={{ marginLeft: "auto" }}>Einrichtung</span></div>
      <div className="stack" style={{ gap: 8 }}>
        <div className="small muted">Schritt {step + 1} von {STEPS.length} · {STEPS[step]}</div>
        <div className="progress" aria-hidden="true"><div style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
      </div>

      {step === 0 && (
        <section className="stack">
          <h1>Diese Instanz ist noch nicht eingerichtet</h1>
          <p className="muted" style={{ margin: 0 }}>Gib den Setup-Code ein, damit nur du sie einrichten kannst.</p>
          <div className="field"><label htmlFor="code">Setup-Code</label><input id="code" className="mono" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX" /></div>
          <div className="small muted">Steht im Log des Containers:</div>
          <div className="code">docker compose logs quarterdeck | grep "Setup-Code"</div>
        </section>
      )}

      {step === 1 && (
        <section className="stack">
          <h1>Wo läuft Quarterdeck?</h1>
          <div className="field"><label htmlFor="url">Öffentliche Adresse</label><input id="url" className="mono" value={publicUrl} onChange={(e) => setPublicUrl(e.target.value)} /></div>
          <div className="field">
            <label>Datenbank</label>
            <button type="button" className="opt" aria-pressed={db === "sqlite"} onClick={() => setDb("sqlite")}><span><b>SQLite</b> <span className="chip">empfohlen zum Start</span><br /><span className="small muted">Eine Datei im Volume. Später per Export und Import auf PostgreSQL umziehbar.</span></span></button>
            <button type="button" className="opt" aria-pressed={db === "postgres"} onClick={() => { setDb("postgres"); setDbStatus(null); }}><span><b>PostgreSQL</b><br /><span className="small muted">Eigener Server oder Managed, z. B. Neon.</span></span></button>
          </div>
          {db === "postgres" && (
            <>
              <div className="field"><label htmlFor="pg">Verbindungs-URL</label><input id="pg" className="mono" type="password" value={pgUrl} onChange={(e) => { setPgUrl(e.target.value); setDbStatus(null); }} placeholder="postgres://user:pass@host:5432/quarterdeck" /></div>
              <div className="row"><button type="button" className="btn" disabled={busy || !pgUrl} onClick={testDb}>Verbindung testen</button>{dbStatus && <span className="chip ok">{dbStatus}</span>}</div>
            </>
          )}
          <div className="small muted">Session-Secret, Encryption-Key und Webhook-Secret werden automatisch erzeugt.</div>
        </section>
      )}

      {step === 2 && (
        <section className="stack">
          <h1>GitHub verbinden</h1>
          <p className="muted" style={{ margin: 0 }}>Optional: Lege eine OAuth-App an und kopiere Client-ID und Secret hierher. Du kannst GitHub auch später in den Einstellungen verbinden.</p>
          <div className="small">Unter <a href="https://github.com/settings/applications/new" target="_blank" rel="noreferrer">github.com/settings/applications/new</a> eintragen:</div>
          <div className="code">{`Homepage URL   ${publicUrl}\nCallback URL   ${publicUrl}/api/v1/github/callback`}</div>
          <div className="field"><label htmlFor="cid">Client-ID</label><input id="cid" className="mono" value={clientId} onChange={(e) => setClientId(e.target.value)} /></div>
          <div className="field"><label htmlFor="cs">Client-Secret</label><input id="cs" className="mono" type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} /></div>
        </section>
      )}

      {step === 3 && (
        <section className="stack">
          <h1>Wie meldet man sich an?</h1>
          <p className="muted" style={{ margin: 0 }}>Wähle eine oder mehrere Methoden. Später änderbar in den Einstellungen.</p>
          <button type="button" className="opt" aria-pressed={methods.includes("local")} onClick={() => toggle("local")}><span><b>E-Mail und Passwort</b><br /><span className="small muted">Eingebaut, ohne externen Dienst.</span></span></button>
          <button type="button" className="opt" aria-pressed={methods.includes("oidc")} onClick={() => toggle("oidc")}><span><b>OpenID Connect (SSO)</b><br /><span className="small muted">Keycloak, Authentik, Auth0, Microsoft Entra, Google, Supabase Auth und andere.</span></span></button>
          {methods.includes("oidc") && (
            <div className="card stack" style={{ padding: 16 }}>
              <div className="small">Redirect-URI beim Anbieter eintragen:</div>
              <div className="code">{`${publicUrl}/api/v1/auth/oidc/callback`}</div>
              <div className="field"><label htmlFor="oi">Issuer-URL</label><input id="oi" className="mono" placeholder="https://id.example.org/realms/main" value={oidc.issuer} onChange={(e) => setOidc({ ...oidc, issuer: e.target.value })} /></div>
              <div className="field"><label htmlFor="oc">Client-ID</label><input id="oc" className="mono" value={oidc.clientId} onChange={(e) => setOidc({ ...oidc, clientId: e.target.value })} /></div>
              <div className="field"><label htmlFor="os">Client-Secret</label><input id="os" className="mono" type="password" value={oidc.clientSecret} onChange={(e) => setOidc({ ...oidc, clientSecret: e.target.value })} /></div>
              <div className="field"><label htmlFor="od">Name auf dem Button (optional)</label><input id="od" placeholder="Single Sign-On" value={oidc.displayName} onChange={(e) => setOidc({ ...oidc, displayName: e.target.value })} /></div>
            </div>
          )}
          <button type="button" className="opt" aria-pressed={methods.includes("github")} onClick={() => toggle("github")} disabled={!clientId}><span><b>Mit GitHub anmelden</b><br /><span className="small muted">{clientId ? "Nutzt die GitHub-App aus dem vorigen Schritt." : "Erst im Schritt GitHub eine App eintragen."}</span></span></button>
        </section>
      )}

      {step === LAST && (
        <section className="stack">
          <h1>{done ? "Gespeichert" : "Alles bereit"}</h1>
          <div className="card">
            {[["Adresse", publicUrl], ["Datenbank", db === "sqlite" ? "SQLite" : "PostgreSQL"], ["GitHub", clientId ? `OAuth-App ${clientId}` : "später in den Einstellungen"], ["Anmeldung", methods.map((m) => ({ local: "E-Mail", oidc: "SSO", github: "GitHub" })[m]).join(", ")], ["Push im Browser", push ? "an, Schlüssel werden erzeugt" : "aus"]].map(([k, v]) => (
              <div key={k} className="row" style={{ padding: "12px 16px", borderTop: "1px solid var(--line)", justifyContent: "space-between" }}><span>{k}</span><span className="small muted mono">{v}</span></div>
            ))}
          </div>
          {!done && (
            <button type="button" className="opt" aria-pressed={push} onClick={() => setPush(!push)}><span><b>Push-Nachrichten im Browser</b><br /><span className="small muted">Optional. Meldungen auch bei geschlossener App. Braucht eine https-Adresse (localhost geht auch). Die Schlüssel erzeugt Quarterdeck selbst.</span></span></button>
          )}
          <div className="small muted">{done ? "Quarterdeck startet neu und lädt diese Seite gleich neu." : "Wird nach quarterdeck.env geschrieben (Rechte 600). Secrets erscheinen nie im Browser."}</div>
        </section>
      )}

      {error && <div className="error" role="alert">{error}</div>}

      <div className="row" style={{ justifyContent: "space-between" }}>
        <button type="button" className="btn" disabled={step <= 1 || busy || done} onClick={() => setStep(step - 1)}>Zurück</button>
        {step === 0 && <button type="button" className="btn pri" disabled={!canNext || busy} onClick={unlock}>Weiter</button>}
        {step > 0 && step < LAST && <button type="button" className="btn pri" disabled={!canNext || busy} onClick={() => setStep(step + 1)}>Weiter</button>}
        {step === LAST && <button type="button" className="btn pri" disabled={busy || done} onClick={complete}>Speichern und neu starten</button>}
      </div>
    </div>
  );
}
