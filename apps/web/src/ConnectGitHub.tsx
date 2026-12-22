// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState, type FormEvent } from "react";
import { api, errorText, type GitHubStatus } from "./api";
import { RegisterApp } from "./GitHubApp";
import { t } from "./i18n";
import type { SettingItem, SettingsOverview } from "./Settings";

/** The two values of the app, and GitHub added to the ways to sign in where this page may change that. */
export function connectValues(items: Pick<SettingItem, "key" | "state" | "value">[], id: string, secret: string): Record<string, string> {
  const methods = items.find((i) => i.key === "AUTH_METHODS");
  const now = (methods?.value ?? "local").split(",").map((m) => m.trim()).filter(Boolean);
  return {
    GITHUB_CLIENT_ID: id.trim(),
    GITHUB_CLIENT_SECRET: secret.trim(),
    ...(methods?.state === "editable" && !now.includes("github") && { AUTH_METHODS: [...now, "github"].join(",") }),
  };
}

/** An admin registers the app on GitHub and enters its two values right here, without the settings list. */
export function ConnectGitHub({ apiUrl, admin, setup, mode }: { apiUrl: string; admin: boolean; setup: GitHubStatus["setup"]; mode: GitHubStatus["mode"] }) {
  const [settings, setSettings] = useState<SettingsOverview | null>(null);
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [state, setState] = useState<"form" | "saving" | "restarting" | "restart-yourself">("form");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (admin) api<SettingsOverview>(apiUrl, "/v1/settings").then(setSettings, (e) => setError(errorText(e)));
  }, [apiUrl, admin]);

  if (!admin) return <div className="card" style={{ padding: 16 }}><p style={{ margin: 0 }}>{t("GitHub is not set up on this instance yet. Ask an admin of this instance.", "GitHub ist auf dieser Instanz noch nicht eingerichtet. Frag einen Admin dieser Instanz.")}</p></div>;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setState("saving");
    try {
      const saved = await api<{ overview: SettingsOverview }>(apiUrl, "/v1/settings", { method: "PUT", json: { set: connectValues(settings?.items ?? [], id, secret) } });
      setSecret("");
      if (!saved.overview.canRestart) return setState("restart-yourself");
      await api(apiUrl, "/v1/settings/restart", { method: "POST", json: {} });
      setState("restarting");
      const started = Date.now();
      const poll = async () => {
        try {
          const r = await fetch(`${new URL(apiUrl, location.href).origin}/healthz`, { cache: "no-store" });
          if (r.ok && Date.now() - started > 1500) return location.reload();
        } catch {
          // still down
        }
        if (Date.now() - started > 60_000) return setState("restart-yourself");
        setTimeout(() => void poll(), 1000);
      };
      void poll();
    } catch (err) {
      setError(errorText(err));
      setState("form");
    }
  }

  return (
    <section className="card stack" style={{ padding: 16 }} aria-labelledby="connect-gh">
      <h2 id="connect-gh" style={{ margin: 0 }}>{t("Connect GitHub", "GitHub verbinden")}</h2>
      {state === "restarting" && <p role="status" style={{ margin: 0 }}>{t("Saved. Restarting, the page reloads by itself …", "Gespeichert. Neustart läuft, die Seite lädt von selbst neu …")}</p>}
      {state === "restart-yourself" && <p role="status" style={{ margin: 0 }}>{t("Saved. Restart the server, then reload this page.", "Gespeichert. Starte den Server neu und lade dann diese Seite neu.")}</p>}
      {(state === "form" || state === "saving") && (
        <>
          <RegisterApp mode={mode} {...setup} />
          {settings && !settings.writable ? (
            <p style={{ margin: 0 }}>{t("2. This instance takes its configuration from the platform. Add", "2. Diese Instanz bekommt ihre Konfiguration von der Plattform. Trage dort")} <code>GITHUB_CLIENT_ID</code> {t("and", "und")} <code>GITHUB_CLIENT_SECRET</code> {t("there and deploy again.", "ein und deploye neu.")}</p>
          ) : (
            <form className="stack" onSubmit={submit}>
              <p className="muted" style={{ margin: 0 }}>{t("2. Enter what GitHub shows you. This also switches on “Sign in with GitHub”.", "2. Trage ein, was GitHub dir anzeigt. Damit wird auch „Mit GitHub anmelden“ aktiv.")}</p>
              <input aria-label="Client ID" placeholder="Client ID" autoComplete="off" value={id} onChange={(e) => setId(e.target.value)} />
              <input aria-label="Client secret" placeholder="Client secret" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
              <button type="submit" className="btn pri" disabled={state === "saving" || !id.trim() || !secret.trim()}>{t("Save and connect", "Speichern und verbinden")}</button>
            </form>
          )}
        </>
      )}
      {error && <div className="error" role="alert">{error}</div>}
    </section>
  );
}
