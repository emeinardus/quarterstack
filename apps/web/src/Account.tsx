// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorText, formatTimestamp, type Profile, type SessionInfo } from "./api";
import { lang, t } from "./i18n";
import { forget } from "./offline";

/** Your own account: profile, password, signed-in devices and deletion. */
export function Account({ apiUrl }: { apiUrl: string }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [form, setForm] = useState({ name: "", email: "", timezone: "", currentPassword: "" });
  const [password, setPassword] = useState({ currentPassword: "", password: "" });
  const [remove, setRemove] = useState({ email: "", password: "" });
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const show = (p: Profile) => {
    setProfile(p);
    setForm({ name: p.name, email: p.email, timezone: p.timezone, currentPassword: "" });
  };

  // "Export my data" on the settings page leads here.
  useEffect(() => {
    if (profile && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [profile]);

  const load = useCallback(async () => {
    const [p, s] = await Promise.all([api<Profile>(apiUrl, "/v1/me"), api<SessionInfo[]>(apiUrl, "/v1/me/sessions")]);
    show(p);
    setSessions(s);
  }, [apiUrl]);

  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
  }, [load]);

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
      setMessage(done);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!profile) return error ? <div className="error" role="alert">{error}</div> : null;
  const emailChanged = form.email.trim().toLowerCase() !== profile.email;

  const saveProfile = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const json = { name: form.name, timezone: form.timezone, ...(emailChanged && { email: form.email, currentPassword: form.currentPassword }) };
      show(await api<Profile>(apiUrl, "/v1/me", { method: "PATCH", json }));
    }, t("Saved.", "Gespeichert."));
  };

  const savePassword = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api(apiUrl, "/v1/me/password", { method: "POST", json: password });
      setPassword({ currentPassword: "", password: "" });
      setSessions(await api<SessionInfo[]>(apiUrl, "/v1/me/sessions"));
    }, t("Password changed. All other devices were signed out.", "Passwort geändert. Alle anderen Geräte wurden abgemeldet."));
  };

  const endSession = (id: string) =>
    void run(async () => {
      await api(apiUrl, `/v1/me/sessions/${id}`, { method: "DELETE" });
      setSessions((list) => list.filter((s) => s.id !== id));
    }, t("Device signed out.", "Gerät abgemeldet."));

  const deleteAccount = (e: FormEvent) => {
    e.preventDefault();
    if (!confirm(t("Delete your account and all of your data? This cannot be undone.", "Konto und alle deine Daten löschen? Das lässt sich nicht rückgängig machen."))) return;
    void run(async () => {
      await api(apiUrl, "/v1/me", { method: "DELETE", json: { email: remove.email, ...(profile.hasPassword && { password: remove.password }) } });
      await forget();
      location.assign("/");
    }, "");
  };

  return (
    <div className="stack">
      <h1>{t("Account", "Konto")}</h1>
      {error && <div className="error" role="alert">{error}</div>}
      {message && <div className="small" role="status">{message}</div>}

      <form className="card stack" style={{ padding: 16 }} onSubmit={saveProfile}>
        <h2>{t("Profile", "Profil")}</h2>
        <div className="field"><label htmlFor="name">{t("Name", "Name")}</label><input id="name" autoComplete="name" maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
        <div className="field">
          <label htmlFor="email">{t("E-mail", "E-Mail")}</label>
          <input id="email" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} readOnly={!profile.hasPassword} required />
          {!profile.hasPassword && <span className="small muted">{t("Comes from your sign-in provider.", "Kommt von deinem Anmelde-Anbieter.")}</span>}
        </div>
        {emailChanged && (
          <div className="field"><label htmlFor="emailpw">{t("Current password", "Aktuelles Passwort")}</label><input id="emailpw" type="password" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} required /></div>
        )}
        <div className="field">
          <label htmlFor="tz">{t("Time zone", "Zeitzone")}</label>
          <input id="tz" list="timezones" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} required />
          <datalist id="timezones">{Intl.supportedValuesOf("timeZone").map((z) => <option key={z} value={z} />)}</datalist>
        </div>
        <button className="btn pri" type="submit" disabled={busy}>{t("Save", "Speichern")}</button>
      </form>

      {profile.hasPassword && (
        <form className="card stack" style={{ padding: 16 }} onSubmit={savePassword}>
          <h2>{t("Change password", "Passwort ändern")}</h2>
          <div className="field"><label htmlFor="old">{t("Current password", "Aktuelles Passwort")}</label><input id="old" type="password" autoComplete="current-password" value={password.currentPassword} onChange={(e) => setPassword({ ...password, currentPassword: e.target.value })} required /></div>
          <div className="field">
            <label htmlFor="new">{t("New password", "Neues Passwort")}</label>
            <input id="new" type="password" autoComplete="new-password" minLength={12} value={password.password} onChange={(e) => setPassword({ ...password, password: e.target.value })} required />
            <span className="small muted">{t("At least 12 characters.", "Mindestens 12 Zeichen.")}</span>
          </div>
          <button className="btn" type="submit" disabled={busy}>{t("Change password", "Passwort ändern")}</button>
        </form>
      )}

      <div className="card stack" style={{ padding: 16 }}>
        <h2>{t("Signed-in devices", "Angemeldete Geräte")}</h2>
        {sessions.map((s) => (
          <div key={s.id} className="row" style={{ justifyContent: "space-between", gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <div className="small" style={{ overflowWrap: "anywhere" }}>{s.userAgent ?? t("Unknown device", "Unbekanntes Gerät")}</div>
              <div className="small muted">{t("Signed in", "Angemeldet")} {formatTimestamp(s.createdAt)}{s.current && ` · ${t("this device", "dieses Gerät")}`}</div>
            </div>
            {!s.current && <button type="button" className="btn" disabled={busy} onClick={() => endSession(s.id)}>{t("Sign out", "Abmelden")}</button>}
          </div>
        ))}
      </div>

      <section id="export" className="card stack" style={{ padding: 16 }}>
        <h2>{t("Export your data", "Daten exportieren")}</h2>
        <p className="small muted" style={{ margin: 0 }}>{t("One zip file with everything of yours: projects, tasks, notes (also as Markdown files), inbox, bookmarks, snippets, standup days, reviews and settings. Passwords, tokens and credentials are not included.", "Eine ZIP-Datei mit allem, was dir gehört: Projekte, Aufgaben, Notizen (auch als Markdown-Dateien), Inbox, Lesezeichen, Snippets, Standup-Tage, Reviews und Einstellungen. Passwörter, Tokens und Zugangsdaten sind nicht enthalten.")}</p>
        <a className="btn" style={{ alignSelf: "flex-start" }} href={`${apiUrl}/v1/me/export?language=${lang}`} download>{t("Download zip", "ZIP herunterladen")}</a>
        {profile.role === "admin" && <p className="small muted" style={{ margin: 0 }}>{t("To move the whole instance with all accounts:", "Um die ganze Instanz mit allen Konten umzuziehen:")} <code>qs db export</code></p>}
      </section>

      <form className="card stack" style={{ padding: 16 }} onSubmit={deleteAccount}>
        <h2>{t("Delete account", "Konto löschen")}</h2>
        <p className="small muted">{t("Removes your account with all projects, tasks, notes, skills and connections. To keep a copy, download the zip above first.", "Entfernt dein Konto mit allen Projekten, Aufgaben, Notizen, Skills und Verbindungen. Wenn du eine Kopie behalten willst, lade vorher die ZIP-Datei oben herunter.")}</p>
        <div className="field"><label htmlFor="del">{t("Type your e-mail address", "Deine E-Mail-Adresse eingeben")}</label><input id="del" type="email" autoComplete="off" value={remove.email} onChange={(e) => setRemove({ ...remove, email: e.target.value })} required /></div>
        {profile.hasPassword && <div className="field"><label htmlFor="delpw">{t("Password", "Passwort")}</label><input id="delpw" type="password" autoComplete="current-password" value={remove.password} onChange={(e) => setRemove({ ...remove, password: e.target.value })} required /></div>}
        <button className="btn" type="submit" disabled={busy}>{t("Delete account", "Konto löschen")}</button>
      </form>
    </div>
  );
}
