// SPDX-License-Identifier: AGPL-3.0-only
import { useState, type FormEvent } from "react";
import { api, ApiError, setCsrfToken, type User } from "./api";
import { t } from "./i18n";
import { LanguageSwitch } from "./LanguageSwitch";

/** Where the wizard leaves the code for the page that creates the first account. */
export const FIRST_CODE = "qs.first-code";

/** Sign-in and, while the instance allows it, sign-up. */
export function Auth({ apiUrl, signupOpen, firstAccount, methods, passwordReset, onSignedIn }: { apiUrl: string; signupOpen: boolean; firstAccount: boolean; methods: { id: string; label: string }[]; passwordReset: "email" | "operator" | null; onSignedIn: (u: User) => void }) {
  const local = methods.some((m) => m.id === "local");
  const external = methods.filter((m) => m.id !== "local");
  const [mode, setMode] = useState<"login" | "register" | "forgot">(signupOpen && local ? "register" : "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [prefilled] = useState(() => !!sessionStorage.getItem(FIRST_CODE));
  const [setupCode, setSetupCode] = useState(() => sessionStorage.getItem(FIRST_CODE) ?? "");
  const [busy, setBusy] = useState(false);
  // An external provider sends people back with ?login_error=… on failure.
  const [error, setError] = useState<string | null>(new URLSearchParams(location.search).get("login_error"));

  const [sent, setSent] = useState(false);

  async function forgot(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(apiUrl, "/v1/auth/password-reset", { method: "POST", json: { email } });
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? (err.detail ?? err.title) : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (mode === "forgot") {
    return (
      <div className="wizard">
        <div className="brand"><span className="logo">q/</span>Quarterstack</div>
        <h1>{t("Forgot password", "Passwort vergessen")}</h1>
        {passwordReset === "email" && sent && <p>{t("If there is an account for this address, a link is on its way. It is valid for 30 minutes.", "Wenn es zu dieser Adresse ein Konto gibt, ist ein Link unterwegs. Er gilt 30 Minuten.")}</p>}
        {passwordReset === "email" && !sent && (
          <form className="stack" onSubmit={forgot}>
            <div className="field"><label htmlFor="fe">{t("E-mail", "E-Mail")}</label><input id="fe" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
            {error && <div className="error" role="alert">{error}</div>}
            <button className="btn pri" type="submit" disabled={busy}>{t("Send link", "Link senden")}</button>
          </form>
        )}
        {passwordReset === "operator" && (
          <>
            <p>{t("This instance cannot send e-mail. Ask whoever runs it for a one-time link, created with:", "Diese Instanz verschickt keine E-Mails. Bitte die Person, die sie betreibt, um einen Einmal-Link. Er wird so erzeugt:")}</p>
            <div className="code">qs user reset-link you@example.org</div>
          </>
        )}
        <button type="button" className="btn" onClick={() => { setMode("login"); setSent(false); setError(null); }}>{t("Back to sign in", "Zurück zur Anmeldung")}</button>
      </div>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const path = mode === "login" ? "/v1/auth/login" : "/v1/auth/register";
      const json = mode === "login" ? { email, password } : { email, password, name, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(firstAccount && { setupCode }) };
      const r = await api<{ user: User; csrfToken: string }>(apiUrl, path, { method: "POST", json });
      setCsrfToken(r.csrfToken);
      sessionStorage.removeItem(FIRST_CODE);
      onSignedIn(r.user);
    } catch (err) {
      setError(err instanceof ApiError ? (err.detail ?? err.title) : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wizard">
      <div className="brand"><span className="logo">q/</span>Quarterstack</div>
      <LanguageSwitch />
      <h1>{mode === "login" ? t("Sign in", "Anmelden") : t("Create account", "Konto anlegen")}</h1>
      {firstAccount && prefilled && <p className="muted" style={{ margin: 0 }}>{t("The last step: the first account becomes admin.", "Letzter Schritt: Das erste Konto wird Admin.")}</p>}
      {firstAccount && (!prefilled || error) && (
        <div className="field">
          <label htmlFor="sc">Setup-Code</label>
          <input id="sc" className="mono" autoComplete="one-time-code" value={setupCode} onChange={(e) => setSetupCode(e.target.value)} placeholder="XXXX-XXXX-XXXX" />
          <span className="small muted">{t("The first account becomes admin.", "Das erste Konto wird Admin.")}{!prefilled && <> {t("The code is in the server’s log. With Docker:", "Der Code steht im Log des Servers. Mit Docker:")} <code>docker compose exec quarterstack qs user first-code</code></>}</span>
        </div>
      )}
      {external.map((m) => (
        <a key={m.id} className="btn" href={`${apiUrl}/v1/auth/${m.id}/start?redirect=${encodeURIComponent(location.origin + location.pathname)}${firstAccount && setupCode ? `&code=${encodeURIComponent(setupCode)}` : ""}`}>{t("Continue with", "Weiter mit")} {m.label}</a>
      ))}
      {local && external.length > 0 && <div className="small muted" style={{ textAlign: "center" }}>{t("or", "oder")}</div>}
      {local && signupOpen && !firstAccount && (
        <div className="row" role="tablist" aria-label={t("Sign in or sign up", "Anmelden oder registrieren")}>
          <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "btn pri" : "btn"} onClick={() => setMode("login")}>{t("Sign in", "Anmelden")}</button>
          <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "btn pri" : "btn"} onClick={() => setMode("register")}>{t("Sign up", "Registrieren")}</button>
        </div>
      )}
      {!local && error && <div className="error" role="alert">{error}</div>}
      {local && <form className="stack" onSubmit={submit}>
        {mode === "register" && <div className="field"><label htmlFor="n">{t("Name", "Name")}</label><input id="n" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required /></div>}
        <div className="field"><label htmlFor="e">{t("E-mail", "E-Mail")}</label><input id="e" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div className="field">
          <label htmlFor="p">{t("Password", "Passwort")}</label>
          <input id="p" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "register" ? 12 : undefined} value={password} onChange={(e) => setPassword(e.target.value)} required />
          {mode === "register" && <span className="small muted">{t("At least 12 characters.", "Mindestens 12 Zeichen.")}</span>}
        </div>
        {error && <div className="error" role="alert">{error}</div>}
        <button className="btn pri" type="submit" disabled={busy}>{mode === "login" ? t("Sign in", "Anmelden") : t("Create account", "Konto anlegen")}</button>
        {mode === "login" && passwordReset && <button type="button" className="btn" onClick={() => { setMode("forgot"); setError(null); }}>{t("Forgot password?", "Passwort vergessen?")}</button>}
      </form>}
    </div>
  );
}
