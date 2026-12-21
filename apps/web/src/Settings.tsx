// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorText, formatTimestamp } from "./api";

export interface SettingItem {
  key: string;
  group: string;
  secret: boolean;
  state: "editable" | "locked" | "platform" | "planned";
  source: string;
  value: string | null;
  isSet: boolean;
  example: string | null;
  description: { de: string; en: string };
  pendingRestart: boolean;
}
export interface SettingsOverview {
  writable: boolean;
  reason: "platform" | "file" | null;
  canRestart: boolean;
  restartPending: boolean;
  groups: { id: string; title: { de: string; en: string } }[];
  items: SettingItem[];
  history: { key: string; action: string; at: string; by: string | null }[];
}

/** What to send for the edits made so far: new values, and keys to remove. Pure, so it is tested without a browser. */
export function pendingChanges(items: SettingItem[], drafts: Record<string, string>, cleared: Set<string>) {
  const set: Record<string, string> = {};
  const clear: string[] = [];
  for (const item of items) {
    if (item.state !== "editable") continue;
    const draft = drafts[item.key];
    if (cleared.has(item.key) && item.isSet) {
      clear.push(item.key);
    } else if (draft !== undefined) {
      const text = draft.trim();
      if (item.secret) {
        if (text !== "") set[item.key] = text;
      } else if (text === "") {
        if (item.isSet) clear.push(item.key);
      } else if (text !== (item.value ?? "")) {
        set[item.key] = text;
      }
    }
  }
  return { set, clear };
}

const WHY: Record<string, string> = {
  platform: "Diese Plattform verwaltet die Umgebungsvariablen. Ändere sie dort; diese Seite zeigt nur an.",
  file: "Die Konfigurationsdatei ist nicht beschreibbar. Diese Seite zeigt nur an.",
};

/** The instance configuration for admins. Secrets are replaced, never shown. */
export function Settings({ apiUrl }: { apiUrl: string }) {
  const [data, setData] = useState<SettingsOverview | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [cleared, setCleared] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);

  const load = useCallback(async () => {
    setData(await api<SettingsOverview>(apiUrl, "/v1/settings"));
  }, [apiUrl]);
  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
  }, [load]);

  const changes = useMemo(() => (data ? pendingChanges(data.items, drafts, cleared) : { set: {}, clear: [] }), [data, drafts, cleared]);
  const count = Object.keys(changes.set).length + changes.clear.length;

  async function save() {
    setError(null);
    setSaved(false);
    setBusy(true);
    try {
      const r = await api<{ overview: SettingsOverview }>(apiUrl, "/v1/settings", { method: "PUT", json: changes });
      setData(r.overview);
      setDrafts({});
      setCleared(new Set());
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function restart() {
    if (!confirm("Quarterdeck jetzt neu starten? Die Seite ist für einen Moment nicht erreichbar.")) return;
    setError(null);
    try {
      await api(apiUrl, "/v1/settings/restart", { method: "POST", json: {} });
      setRestarting(true);
      // The server is gone for a moment; reload when it answers again.
      const started = Date.now();
      const poll = async () => {
        try {
          const r = await fetch(`${new URL(apiUrl, location.href).origin}/healthz`, { cache: "no-store" });
          if (r.ok && Date.now() - started > 1500) return location.reload();
        } catch {
          /* still restarting */
        }
        if (Date.now() - started < 60_000) setTimeout(poll, 1000);
        else setRestarting(false);
      };
      setTimeout(poll, 1000);
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!data) return <div className="stack"><h1>Einstellungen</h1>{error ? <div className="error" role="alert">{error}</div> : <p className="muted">Lädt …</p>}</div>;

  const q = filter.trim().toLowerCase();
  const visible = data.items.filter((i) => i.state !== "planned" && (q === "" || i.key.toLowerCase().includes(q) || i.description.de.toLowerCase().includes(q)));

  return (
    <div className="stack">
      <h1>Einstellungen</h1>
      <p className="muted" style={{ margin: 0 }}>
        Zugänge und Schalter dieser Instanz. Geheime Werte kannst du ersetzen oder entfernen, aber nie ansehen. Änderungen stehen in der Konfigurationsdatei und gelten nach einem Neustart.
      </p>
      {error && <div className="error" role="alert">{error}</div>}
      {!data.writable && <div className="card editor" role="status">{WHY[data.reason ?? "file"]}</div>}
      {(data.restartPending || saved) && (
        <div className="card editor stack" role="status">
          <strong>Neustart nötig</strong>
          <span className="small muted">Gespeicherte Änderungen gelten erst, wenn Quarterdeck neu gestartet wurde.</span>
          {data.canRestart ? (
            <div><button className="btn pri" type="button" disabled={restarting} onClick={() => void restart()}>{restarting ? "Startet neu …" : "Jetzt neu starten"}</button></div>
          ) : (
            <span className="small">Starte den Server selbst neu{data.reason === "platform" ? " (auf deiner Plattform)" : ""}.</span>
          )}
        </div>
      )}
      <input aria-label="Einstellungen filtern" placeholder="Schlüssel oder Beschreibung suchen" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {data.groups.map((g) => {
        const items = visible.filter((i) => i.group === g.id);
        if (items.length === 0) return null;
        return (
          <details key={g.id} className="card" open={q !== "" || g.id === "signin"}>
            <summary style={{ padding: "14px 16px", cursor: "pointer" }}><strong>{g.title.de}</strong> <span className="small muted">({items.length})</span></summary>
            {items.map((i) => (
              <div key={i.key} className="item stack">
                <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
                  <span className="mono" style={{ wordBreak: "break-all" }}>{i.key}</span>
                  <span className="row" style={{ gap: 6 }}>
                    {i.secret && <span className="chip">geheim</span>}
                    {i.state === "locked" && <span className="chip">gesperrt</span>}
                    {i.state === "platform" && <span className="chip">von der Plattform</span>}
                    {i.pendingRestart && <span className="chip">Neustart nötig</span>}
                  </span>
                </div>
                <div className="small muted">{i.description.de}</div>
                {i.state === "editable" && data.writable && (
                  i.secret ? (
                    <div className="row" style={{ gap: 8 }}>
                      <input
                        type="password"
                        autoComplete="new-password"
                        aria-label={`${i.key} neu setzen`}
                        placeholder={i.isSet ? "gesetzt – neuen Wert eingeben zum Ersetzen" : "nicht gesetzt"}
                        value={drafts[i.key] ?? ""}
                        disabled={cleared.has(i.key)}
                        onChange={(e) => setDrafts({ ...drafts, [i.key]: e.target.value })}
                      />
                      {i.isSet && (
                        <button
                          className="btn"
                          type="button"
                          aria-pressed={cleared.has(i.key)}
                          onClick={() => {
                            const next = new Set(cleared);
                            if (!next.delete(i.key)) next.add(i.key);
                            setCleared(next);
                          }}
                        >
                          {cleared.has(i.key) ? "Bleibt" : "Entfernen"}
                        </button>
                      )}
                    </div>
                  ) : (
                    <input
                      aria-label={i.key}
                      placeholder={i.example ?? "nicht gesetzt"}
                      value={drafts[i.key] ?? i.value ?? ""}
                      onChange={(e) => setDrafts({ ...drafts, [i.key]: e.target.value })}
                    />
                  )
                )}
                {(i.state !== "editable" || !data.writable) && (
                  <div className="small">{i.secret ? (i.isSet ? "gesetzt" : "nicht gesetzt") : i.value ?? "nicht gesetzt"}</div>
                )}
                {i.state === "locked" && <div className="small muted">Wird hier nicht geändert: Ein falscher Wert sperrt dich aus oder macht gespeicherte Tokens unlesbar. Siehe Dokumentation zur Konfiguration.</div>}
              </div>
            ))}
          </details>
        );
      })}
      {data.writable && (
        <div className="card editor row savebar" style={{ justifyContent: "space-between" }}>
          <span className="small">{count === 0 ? "Keine Änderungen" : `${count} Änderung${count === 1 ? "" : "en"}`}</span>
          <span className="row" style={{ gap: 8 }}>
            {count > 0 && <button className="btn" type="button" onClick={() => { setDrafts({}); setCleared(new Set()); }}>Verwerfen</button>}
            <button className="btn pri" type="button" disabled={busy || count === 0} onClick={() => void save()}>Speichern</button>
          </span>
        </div>
      )}
      <div className="card">
        <div style={{ padding: "14px 16px" }}><strong>Verlauf</strong> <span className="small muted">(nur Schlüssel, nie Werte)</span></div>
        {data.history.length === 0 && <p className="muted" style={{ padding: "0 16px 16px", margin: 0 }}>Noch keine Änderungen über diese Seite.</p>}
        {data.history.map((h, n) => (
          <div key={n} className="item small">
            <span className="mono">{h.key}</span> · {h.action === "set" ? "gesetzt" : "entfernt"} · {formatTimestamp(h.at)}{h.by ? ` · ${h.by}` : ""}
          </div>
        ))}
      </div>
    </div>
  );
}
