// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorText, formatTimestamp, type AccessToken } from "./api";
import { t } from "./i18n";

const SCOPE = { skills: t("skills only", "nur Skills"), full: t("everything", "alles") } as const;

/** Personal access tokens for the command line. The token itself is shown once, when it is made. */
export function Tokens({ apiUrl }: { apiUrl: string }) {
  const [items, setItems] = useState<AccessToken[]>([]);
  const [form, setForm] = useState({ name: "", scope: "skills" as AccessToken["scope"], days: "90" });
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setItems((await api<{ items: AccessToken[] }>(apiUrl, "/v1/tokens")).items);
  }, [apiUrl]);

  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
  }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const days = form.days.trim() === "" ? null : Number(form.days);
      const r = await api<{ token: string }>(apiUrl, "/v1/tokens", { method: "POST", json: { name: form.name.trim(), scope: form.scope, expiresInDays: days } });
      setFresh(r.token);
      setCopied(false);
      setForm({ ...form, name: "" });
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(token: AccessToken) {
    if (!confirm(t(`Revoke token “${token.name}”? Programs using it lose access immediately.`, `Token „${token.name}“ widerrufen? Programme, die ihn nutzen, verlieren sofort den Zugriff.`))) return;
    setError(null);
    try {
      await api(apiUrl, `/v1/tokens/${token.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function copy() {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="stack">
      <h1>{t("Access tokens", t("Access tokens", "Zugriffstoken"))}</h1>
      <p className="muted" style={{ margin: 0 }}>{t("For the command line:", "Für die Kommandozeile:")} <span className="mono">qd login --url {location.origin} --token …</span>. {t("A token is shown only once; only a hash is stored.", "Ein Token zeigt sich nur einmal; gespeichert wird nur ein Hash.")}</p>
      {error && <div className="error" role="alert">{error}</div>}
      {fresh && (
        <div className="card editor stack" role="status">
          <strong>{t("New token – copy it now, it will not be shown again", t("New token – copy it now, it will not be shown again", "Neuer Token – jetzt kopieren, er wird nicht noch einmal angezeigt"))}</strong>
          <input readOnly aria-label={t("New token", t("New token", "Neuer Token"))} className="mono" value={fresh} onFocus={(e) => e.currentTarget.select()} />
          <div className="row">
            <button className="btn pri" type="button" onClick={() => void copy()}>{copied ? t("Copied", "Kopiert") : t("Copy", "Kopieren")}</button>
            <button className="btn" type="button" onClick={() => setFresh(null)}>{t("Hide", t("Hide", "Ausblenden"))}</button>
          </div>
        </div>
      )}
      <form className="card editor stack" onSubmit={create}>
        <strong>{t("New token", t("New token", "Neuer Token"))}</strong>
        <input aria-label={t("Name", "Name")} placeholder={t("for example laptop", t("for example laptop", "z. B. Laptop"))} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <select aria-label={t("Permission", t("Permission", "Berechtigung"))} value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value as AccessToken["scope"] })}>
          <option value="skills">{t("Skills only (recommended for qd skills)", t("Skills only (recommended for qd skills)", "Nur Skills (empfohlen für qd skills)"))}</option>
          <option value="full">{t("Everything except account and token management", t("Everything except account and token management", "Alles außer Konto und Token-Verwaltung"))}</option>
        </select>
        <input aria-label={t("Valid for days", t("Valid for days", "Gültig für Tage"))} inputMode="numeric" placeholder={t("Valid for days (empty = no limit)", t("Valid for days (empty = no limit)", "Gültig für Tage (leer = unbegrenzt)"))} value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value.replace(/\D/g, "") })} />
        <button className="btn pri" type="submit" disabled={busy || !form.name.trim()}>{t("Create token", t("Create token", "Token erzeugen"))}</button>
      </form>
      <div className="card">
        {items.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{t("No tokens yet.", t("No tokens yet.", "Noch keine Token."))}</p>}
        {items.map((token) => (
          <div key={token.id} className="item">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <strong>{token.name}</strong>
              <span className="chip">{SCOPE[token.scope]}</span>
            </div>
            <div className="small muted"><span className="mono">{token.prefix}…</span> · {t("created", "erstellt")} {formatTimestamp(token.createdAt)} · {t("last used", "zuletzt benutzt")} {token.lastUsedAt ? formatTimestamp(token.lastUsedAt) : t("never", "nie")} · {token.expiresAt ? t(`expires ${formatTimestamp(token.expiresAt)}`, `läuft ab ${formatTimestamp(token.expiresAt)}`) : t("never expires", "läuft nie ab")}</div>
            <div><button className="btn" type="button" onClick={() => void revoke(token)}>{t("Revoke", t("Revoke", "Widerrufen"))}</button></div>
          </div>
        ))}
      </div>
    </div>
  );
}
