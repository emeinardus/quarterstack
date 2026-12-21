// SPDX-License-Identifier: AGPL-3.0-only
import { useState, type FormEvent } from "react";
import { api, ApiError, setCsrfToken, type User } from "./api";

/** Sign-in and, while the instance allows it, sign-up. */
export function Auth({ apiUrl, signupOpen, methods, onSignedIn }: { apiUrl: string; signupOpen: boolean; methods: { id: string; label: string }[]; onSignedIn: (u: User) => void }) {
  const local = methods.some((m) => m.id === "local");
  const external = methods.filter((m) => m.id !== "local");
  const [mode, setMode] = useState<"login" | "register">(signupOpen && local ? "register" : "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // An external provider sends people back with ?login_error=… on failure.
  const [error, setError] = useState<string | null>(new URLSearchParams(location.search).get("login_error"));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const path = mode === "login" ? "/v1/auth/login" : "/v1/auth/register";
      const json = mode === "login" ? { email, password } : { email, password, name, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
      const r = await api<{ user: User; csrfToken: string }>(apiUrl, path, { method: "POST", json });
      setCsrfToken(r.csrfToken);
      onSignedIn(r.user);
    } catch (err) {
      setError(err instanceof ApiError ? (err.detail ?? err.title) : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wizard">
      <div className="brand"><span className="logo">q/</span>Quarterdeck</div>
      <h1>{mode === "login" ? "Anmelden" : "Konto anlegen"}</h1>
      {external.map((m) => (
        <a key={m.id} className="btn" href={`${apiUrl}/v1/auth/${m.id}/start?redirect=${encodeURIComponent(location.origin + location.pathname)}`}>Weiter mit {m.label}</a>
      ))}
      {local && external.length > 0 && <div className="small muted" style={{ textAlign: "center" }}>oder</div>}
      {local && signupOpen && (
        <div className="row" role="tablist" aria-label="Anmelden oder registrieren">
          <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "btn pri" : "btn"} onClick={() => setMode("login")}>Anmelden</button>
          <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "btn pri" : "btn"} onClick={() => setMode("register")}>Registrieren</button>
        </div>
      )}
      {!local && error && <div className="error" role="alert">{error}</div>}
      {local && <form className="stack" onSubmit={submit}>
        {mode === "register" && <div className="field"><label htmlFor="n">Name</label><input id="n" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required /></div>}
        <div className="field"><label htmlFor="e">E-Mail</label><input id="e" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div className="field">
          <label htmlFor="p">Passwort</label>
          <input id="p" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "register" ? 12 : undefined} value={password} onChange={(e) => setPassword(e.target.value)} required />
          {mode === "register" && <span className="small muted">Mindestens 12 Zeichen.</span>}
        </div>
        {error && <div className="error" role="alert">{error}</div>}
        <button className="btn pri" type="submit" disabled={busy}>{mode === "login" ? "Anmelden" : "Konto anlegen"}</button>
      </form>}
    </div>
  );
}
