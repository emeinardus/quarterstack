// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorText, formatTimestamp, type AccessToken } from "./api";

const SCOPE = { skills: "nur Skills", full: "alles" } as const;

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

  async function revoke(t: AccessToken) {
    if (!confirm(`Token „${t.name}“ widerrufen? Programme, die ihn nutzen, verlieren sofort den Zugriff.`)) return;
    setError(null);
    try {
      await api(apiUrl, `/v1/tokens/${t.id}`, { method: "DELETE" });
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
      <h1>Zugriffstoken</h1>
      <p className="muted" style={{ margin: 0 }}>Für die Kommandozeile: <span className="mono">qd login --url {location.origin} --token …</span>. Ein Token zeigt sich nur einmal; gespeichert wird nur ein Hash.</p>
      {error && <div className="error" role="alert">{error}</div>}
      {fresh && (
        <div className="card editor stack" role="status">
          <strong>Neuer Token – jetzt kopieren, er wird nicht noch einmal angezeigt</strong>
          <input readOnly aria-label="Neuer Token" className="mono" value={fresh} onFocus={(e) => e.currentTarget.select()} />
          <div className="row">
            <button className="btn pri" type="button" onClick={() => void copy()}>{copied ? "Kopiert" : "Kopieren"}</button>
            <button className="btn" type="button" onClick={() => setFresh(null)}>Ausblenden</button>
          </div>
        </div>
      )}
      <form className="card editor stack" onSubmit={create}>
        <strong>Neuer Token</strong>
        <input aria-label="Name" placeholder="z. B. Laptop" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <select aria-label="Berechtigung" value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value as AccessToken["scope"] })}>
          <option value="skills">Nur Skills (empfohlen für qd skills)</option>
          <option value="full">Alles außer Konto und Token-Verwaltung</option>
        </select>
        <input aria-label="Gültig für Tage" inputMode="numeric" placeholder="Gültig für Tage (leer = unbegrenzt)" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value.replace(/\D/g, "") })} />
        <button className="btn pri" type="submit" disabled={busy || !form.name.trim()}>Token erzeugen</button>
      </form>
      <div className="card">
        {items.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>Noch keine Token.</p>}
        {items.map((t) => (
          <div key={t.id} className="item">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <strong>{t.name}</strong>
              <span className="chip">{SCOPE[t.scope]}</span>
            </div>
            <div className="small muted"><span className="mono">{t.prefix}…</span> · erstellt {formatTimestamp(t.createdAt)} · zuletzt benutzt {t.lastUsedAt ? formatTimestamp(t.lastUsedAt) : "nie"} · {t.expiresAt ? `läuft ab ${formatTimestamp(t.expiresAt)}` : "läuft nie ab"}</div>
            <div><button className="btn" type="button" onClick={() => void revoke(t)}>Widerrufen</button></div>
          </div>
        ))}
      </div>
    </div>
  );
}
