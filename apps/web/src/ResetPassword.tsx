// SPDX-License-Identifier: AGPL-3.0-only
import { useState, type FormEvent } from "react";
import { api, errorText } from "./api";
import { t } from "./i18n";

/** The page behind a one-time link: /reset?token=… */
export function ResetPassword({ apiUrl }: { apiUrl: string }) {
  // Kept in memory only; it is taken out of the address bar so it does not stay in the history.
  const [token] = useState(() => {
    const value = new URLSearchParams(location.search).get("token") ?? "";
    history.replaceState(null, "", location.pathname);
    return value;
  });
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(apiUrl, "/v1/auth/password-reset/confirm", { method: "POST", json: { token, password } });
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wizard">
      <div className="brand"><span className="logo">q/</span>Quarterstack</div>
      <h1>{t("Set a new password", "Neues Passwort setzen")}</h1>
      {done ? (
        <p>{t("Your password was changed and all devices were signed out.", "Dein Passwort wurde geändert und alle Geräte wurden abgemeldet.")}</p>
      ) : (
        <form className="stack" onSubmit={submit}>
          <div className="field">
            <label htmlFor="p">{t("New password", "Neues Passwort")}</label>
            <input id="p" type="password" autoComplete="new-password" minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} required />
            <span className="small muted">{t("At least 12 characters.", "Mindestens 12 Zeichen.")}</span>
          </div>
          {error && <div className="error" role="alert">{error}</div>}
          <button className="btn pri" type="submit" disabled={busy}>{t("Save password", "Passwort speichern")}</button>
        </form>
      )}
      <a href="/">{t("Go to sign in", "Zur Anmeldung")}</a>
    </div>
  );
}
