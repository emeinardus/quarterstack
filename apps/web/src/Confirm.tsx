// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorText, setConfirmer } from "./api";
import { t } from "./i18n";

/** Asks for the password again when the server wants to know that it is really this person (settings, new access tokens). */
export function Confirm({ apiUrl }: { apiUrl: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const answer = useRef<((ok: boolean) => void) | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setConfirmer(() => {
      answer.current?.(false);
      setPassword("");
      setError(null);
      dialog.current?.showModal();
      return new Promise<boolean>((resolve) => (answer.current = resolve));
    });
    return () => setConfirmer(null);
  }, []);

  function finish(ok: boolean) {
    setPassword("");
    dialog.current?.close();
    answer.current?.(ok);
    answer.current = null;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(apiUrl, "/v1/me/confirm", { method: "POST", json: { password } });
      finish(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="palette" aria-labelledby="confirm-title" onClose={() => finish(false)}>
      <form className="stack" onSubmit={submit}>
        <h2 id="confirm-title" style={{ margin: 0 }}>{t("Is it you?", "Bist du es?")}</h2>
        <p className="muted" style={{ margin: 0 }}>{t("Enter your password again. You will not be asked for the next ten minutes.", "Gib dein Passwort noch einmal ein. Danach wirst du zehn Minuten lang nicht gefragt.")}</p>
        <input type="password" autoComplete="current-password" aria-label={t("Password", "Passwort")} value={password} onChange={(e) => setPassword(e.target.value)} autoFocus required />
        {error && <div className="error" role="alert">{error}</div>}
        <div className="row">
          <button className="btn pri" type="submit" disabled={busy || !password}>{t("Confirm", "Bestätigen")}</button>
          <button className="btn" type="button" onClick={() => finish(false)}>{t("Cancel", "Abbrechen")}</button>
        </div>
      </form>
    </dialog>
  );
}
