// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorText, type Bookmark, type Page } from "./api";
import { scrollHere } from "./browser";
import { t } from "./i18n";

/** Saved web addresses. The server reads each page's title and description when the instance allows it. */
export function Bookmarks({ apiUrl, found, onChanged }: { apiUrl: string; found: string | null; onChanged: () => Promise<void> }) {
  const [items, setItems] = useState<Bookmark[]>([]);
  const [url, setUrl] = useState("");
  const [editing, setEditing] = useState<{ id: string; title: string; description: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setItems((await api<Page<Bookmark>>(apiUrl, "/v1/bookmarks?limit=100")).items);
  }, [apiUrl]);

  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
  }, [load]);

  async function run(id: string | null, action: () => Promise<unknown>) {
    setError(null);
    setBusy(id ?? "new");
    try {
      await action();
      await Promise.all([load(), onChanged()]);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  function add(e: FormEvent) {
    e.preventDefault();
    void run(null, async () => {
      await api(apiUrl, "/v1/bookmarks", { method: "POST", json: { url } });
      setUrl("");
    });
  }

  return (
    <div className="stack">
      <form className="row" onSubmit={add} style={{ flexWrap: "nowrap" }}>
        <input type="url" inputMode="url" aria-label={t("Address", "Adresse")} placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        <button className="btn pri" type="submit" disabled={!url.trim() || busy === "new"}>{busy === "new" ? t("Reading …", "Liest …") : t("Save", "Speichern")}</button>
      </form>
      {error && <div className="error" role="alert">{error}</div>}

      <div className="card">
        {items.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{t("No bookmarks yet.", "Noch keine Lesezeichen.")}</p>}
        {items.map((b) =>
          editing?.id === b.id ? (
            <form key={b.id} className="item" onSubmit={(e) => { e.preventDefault(); void run(b.id, async () => { await api(apiUrl, `/v1/bookmarks/${b.id}`, { method: "PATCH", json: { title: editing.title, description: editing.description || null } }); setEditing(null); }); }}>
              <input aria-label={t("Title", "Titel")} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
              <textarea aria-label={t("Description", "Beschreibung")} rows={3} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
              <div className="row">
                <button className="btn pri" type="submit" disabled={!editing.title.trim()}>{t("Save", "Speichern")}</button>
                <button className="btn" type="button" onClick={() => setEditing(null)}>{t("Cancel", "Abbrechen")}</button>
              </div>
            </form>
          ) : (
            <div key={b.id} className={b.id === found ? "item found" : "item"} ref={b.id === found ? scrollHere : undefined}>
              <a href={b.url} target="_blank" rel="noopener noreferrer nofollow" style={{ overflowWrap: "anywhere" }}>{b.title}</a>
              {b.description && <span className="small muted">{b.description}</span>}
              <span className="small muted" style={{ overflowWrap: "anywhere" }}>{b.url}</span>
              {b.fetchError && <span className="small error">{t("Page not read:", "Seite nicht gelesen:")} {b.fetchError}</span>}
              <div className="row">
                <button className="btn" type="button" onClick={() => setEditing({ id: b.id, title: b.title, description: b.description ?? "" })}>{t("Edit", "Bearbeiten")}</button>
                <button className="btn" type="button" disabled={busy === b.id} onClick={() => run(b.id, () => api(apiUrl, `/v1/bookmarks/${b.id}/refresh`, { method: "POST" }))}>{busy === b.id ? t("Reading …", "Liest …") : t("Read again", "Neu lesen")}</button>
                <button className="btn" type="button" onClick={() => window.confirm(t("Delete this bookmark?", "Lesezeichen löschen?")) && run(b.id, () => api(apiUrl, `/v1/bookmarks/${b.id}`, { method: "DELETE" }))}>{t("Delete", "Löschen")}</button>
              </div>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
