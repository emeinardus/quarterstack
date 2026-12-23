// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorText, formatTimestamp } from "./api";
import { lang, t } from "./i18n";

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
  platform: t("This platform manages the environment variables. Change them there; this page only shows them.", "Diese Plattform verwaltet die Umgebungsvariablen. Ändere sie dort; diese Seite zeigt nur an."),
  file: t("The configuration file is not writable. This page only shows the values.", "Die Konfigurationsdatei ist nicht beschreibbar. Diese Seite zeigt nur an."),
};

/** The instance configuration for admins. Secrets are replaced, never shown. */
function ConnectionTests({ apiUrl }: { apiUrl: string }) {
  const [text, setText] = useState<string | null>(null);
  const reasons: Record<string, string> = {
    ok: t("works", "funktioniert"),
    not_set: t("not set up", "nicht eingerichtet"),
    refused: t("the values were refused", "die Werte wurden abgelehnt"),
    unreachable: t("no usable answer", "keine brauchbare Antwort"),
    logged: t("no mail server set up, the message was only logged", "kein Mailversand eingerichtet, die Nachricht wurde nur protokolliert"),
  };
  async function run(label: string, call: () => Promise<string>) {
    setText(`${label}: ${t("testing …", "prüfe …")}`);
    try {
      const reason = await call();
      setText(`${label}: ${reasons[reason] ?? reason}`);
    } catch (e) {
      setText(`${label}: ${errorText(e)}`);
    }
  }
  const check = (target: "github" | "oidc", label: string) => run(label, async () => (await api<{ reason: string }>(apiUrl, "/v1/settings/test", { method: "POST", json: { target } })).reason);
  return (
    <section className="stack" aria-label={t("Test connections", "Verbindungen testen")}>
      <div className="row">
        <button type="button" className="btn" onClick={() => check("github", "GitHub")}>{t("Test GitHub", "GitHub testen")}</button>
        <button type="button" className="btn" onClick={() => check("oidc", "OpenID Connect")}>{t("Test OpenID Connect", "OpenID Connect testen")}</button>
        <button type="button" className="btn" onClick={() => run(t("E-mail", "E-Mail"), async () => ((await api<{ sent: boolean }>(apiUrl, "/v1/notifications/test-email", { method: "POST", json: {} })).sent ? "ok" : "logged"))}>{t("Send test e-mail", "Test-E-Mail senden")}</button>
      </div>
      {text && <p className="muted small" role="status">{text}</p>}
      <p className="muted small">{t("Tests use the running configuration: after a change, restart first.", "Getestet wird die laufende Konfiguration: nach einer Änderung erst neu starten.")}</p>
    </section>
  );
}

export function Settings({ apiUrl }: { apiUrl: string }) {
  const [data, setData] = useState<SettingsOverview | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [cleared, setCleared] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState(() => new URLSearchParams(location.search).get("find") ?? "");
  const [error, setError] = useState<string | null>(null);
  /** Shown next to the save button: the top of this long page is out of sight then. */
  const [saveError, setSaveError] = useState<string | null>(null);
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
    setSaveError(null);
    setSaved(false);
    setBusy(true);
    try {
      const r = await api<{ overview: SettingsOverview }>(apiUrl, "/v1/settings", { method: "PUT", json: changes });
      setData(r.overview);
      setDrafts({});
      setCleared(new Set());
      setSaved(true);
    } catch (e) {
      setSaveError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function restart() {
    if (!confirm(t("Restart Quarterstack now? The page is unreachable for a moment.", "Quarterstack jetzt neu starten? Die Seite ist für einen Moment nicht erreichbar."))) return;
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

  if (!data) return <div className="stack"><h1>{t("Settings", "Einstellungen")}</h1>{error ? <div className="error" role="alert">{error}</div> : <p className="muted">{t("Loading …", "Lädt …")}</p>}</div>;

  const q = filter.trim().toLowerCase();
  const groupTitle = (id: string) => data.groups.find((g) => g.id === id)?.title[lang] ?? "";
  const visible = data.items.filter((i) => i.state !== "planned" && (q === "" || i.key.toLowerCase().includes(q) || i.description[lang].toLowerCase().includes(q) || groupTitle(i.group).toLowerCase().includes(q)));

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>{t("Settings", "Einstellungen")}</h1>
        <span className="row"><a className="btn" href="/account">{t("Time zone and account", "Zeitzone und Konto")}</a><a className="btn" href="/account#export">{t("Export data", "Daten exportieren")}</a></span>
      </div>
      <ConnectionTests apiUrl={apiUrl} />
      <p className="muted" style={{ margin: 0 }}>
        {t("Credentials and switches of this instance. You can replace or remove secret values, but never see them. Changes are written to the configuration file and apply after a restart.", "Zugänge und Schalter dieser Instanz. Geheime Werte kannst du ersetzen oder entfernen, aber nie ansehen. Änderungen stehen in der Konfigurationsdatei und gelten nach einem Neustart.")}
      </p>
      {error && <div className="error" role="alert">{error}</div>}
      {!data.writable && <div className="card editor" role="status">{WHY[data.reason ?? "file"]}</div>}
      {(data.restartPending || saved) && (
        <div className="card editor stack" role="status">
          <strong>{t("Restart needed", "Neustart nötig")}</strong>
          <span className="small muted">{t("Saved changes apply only after Quarterstack is restarted.", "Gespeicherte Änderungen gelten erst, wenn Quarterstack neu gestartet wurde.")}</span>
          {data.canRestart ? (
            <div><button className="btn pri" type="button" disabled={restarting} onClick={() => void restart()}>{restarting ? t("Restarting …", "Startet neu …") : t("Restart now", "Jetzt neu starten")}</button></div>
          ) : (
            <span className="small">{t("Restart the server yourself", "Starte den Server selbst neu")}{data.reason === "platform" ? t(" (on your platform)", " (auf deiner Plattform)") : ""}.</span>
          )}
        </div>
      )}
      <input aria-label={t("Filter settings", "Einstellungen filtern")} placeholder={t("Search key or description", "Schlüssel oder Beschreibung suchen")} value={filter} onChange={(e) => setFilter(e.target.value)} />
      {data.groups.map((g) => {
        const items = visible.filter((i) => i.group === g.id);
        if (items.length === 0) return null;
        return (
          <details key={g.id} className="card" open={q !== "" || g.id === "signin"}>
            <summary style={{ padding: "14px 16px", cursor: "pointer" }}><strong>{g.title[lang]}</strong> <span className="small muted">({items.length})</span></summary>
            {items.map((i) => (
              <div key={i.key} className="item stack">
                <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
                  <span className="mono" style={{ wordBreak: "break-all" }}>{i.key}</span>
                  <span className="row" style={{ gap: 6 }}>
                    {i.secret && <span className="chip">{t("secret", "geheim")}</span>}
                    {i.state === "locked" && <span className="chip">{t("locked", "gesperrt")}</span>}
                    {i.state === "platform" && <span className="chip">{t("from the platform", "von der Plattform")}</span>}
                    {i.pendingRestart && <span className="chip">{t("Restart needed", "Neustart nötig")}</span>}
                  </span>
                </div>
                <div className="small muted">{i.description[lang]}</div>
                {i.state === "editable" && data.writable && (
                  i.secret ? (
                    <div className="row" style={{ gap: 8 }}>
                      <input
                        type="password"
                        autoComplete="new-password"
                        aria-label={t(`Set ${i.key} anew`, `${i.key} neu setzen`)}
                        placeholder={i.isSet ? t("set – enter a new value to replace it", "gesetzt – neuen Wert eingeben zum Ersetzen") : t("not set", "nicht gesetzt")}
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
                          {cleared.has(i.key) ? t("Keep", "Bleibt") : t("Remove", "Entfernen")}
                        </button>
                      )}
                    </div>
                  ) : (
                    <input
                      aria-label={i.key}
                      placeholder={i.example ?? t("not set", "nicht gesetzt")}
                      value={drafts[i.key] ?? i.value ?? ""}
                      onChange={(e) => setDrafts({ ...drafts, [i.key]: e.target.value })}
                    />
                  )
                )}
                {(i.state !== "editable" || !data.writable) && (
                  <div className="small">{i.secret ? (i.isSet ? t("set", "gesetzt") : t("not set", "nicht gesetzt")) : i.value ?? t("not set", "nicht gesetzt")}</div>
                )}
                {i.state === "locked" && <div className="small muted">{t("Not changed here: a wrong value locks you out or makes stored tokens unreadable. See the configuration documentation.", "Wird hier nicht geändert: Ein falscher Wert sperrt dich aus oder macht gespeicherte Tokens unlesbar. Siehe Dokumentation zur Konfiguration.")}</div>}
              </div>
            ))}
          </details>
        );
      })}
      {data.writable && (
        <div className="card editor row savebar" style={{ justifyContent: "space-between" }}>
          {saveError && <div className="error" role="alert" style={{ flexBasis: "100%", overflowWrap: "anywhere" }}>{saveError}</div>}
          <span className="small">{count === 0 ? t("No changes", "Keine Änderungen") : t(`${count} change${count === 1 ? "" : "s"}`, `${count} Änderung${count === 1 ? "" : "en"}`)}</span>
          <span className="row" style={{ gap: 8 }}>
            {count > 0 && <button className="btn" type="button" onClick={() => { setDrafts({}); setCleared(new Set()); setSaveError(null); }}>{t("Discard", "Verwerfen")}</button>}
            <button className="btn pri" type="button" disabled={busy || count === 0} onClick={() => void save()}>{t("Save", "Speichern")}</button>
          </span>
        </div>
      )}
      <div className="card">
        <div style={{ padding: "14px 16px" }}><strong>{t("History", "Verlauf")}</strong> <span className="small muted">{t("(keys only, never values)", "(nur Schlüssel, nie Werte)")}</span></div>
        {data.history.length === 0 && <p className="muted" style={{ padding: "0 16px 16px", margin: 0 }}>{t("No changes through this page yet.", "Noch keine Änderungen über diese Seite.")}</p>}
        {data.history.map((h, n) => (
          <div key={n} className="item small">
            <span className="mono">{h.key}</span> · {h.action === "set" ? t("set", "gesetzt") : t("removed", "entfernt")} · {formatTimestamp(h.at)}{h.by ? ` · ${h.by}` : ""}
          </div>
        ))}
      </div>
    </div>
  );
}
