// SPDX-License-Identifier: AGPL-3.0-only
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Bookmarks } from "./Bookmarks";
import { Inbox } from "./Inbox";
import { NoteGraph } from "./NoteGraph";
import { api, ApiError, errorText, type Note, type NoteLinks, type Page, type Project, type SearchHit } from "./api";
import { locale, t } from "./i18n";
import { hitHref } from "./palette";

// The editor is large, so it comes only when a note is opened.
const NoteBody = lazy(() => import("./NoteBody"));
const WIDE = "qs.note-wide";
const AUTOSAVE_MS = 1500;

const KIND: Record<SearchHit["kind"], string> = { project: t("Project", "Projekt"), task: t("Task", "Aufgabe"), note: t("Note", "Notiz"), bookmark: t("Bookmark", "Lesezeichen"), inbox: "Inbox", skill: "Skill" };
type Tab = "notes" | "inbox" | "bookmarks";
const TABS: [Tab, string][] = [["notes", t("Notes", "Notizen")], ["inbox", "Inbox"], ["bookmarks", t("Bookmarks", "Lesezeichen")]];

/** The calendar day on this device as YYYY-MM-DD. */
export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** t("Knowledge", "Wissen"): notes with links and tags, an inbox, bookmarks, and one search over everything. */
export function Knowledge({ apiUrl }: { apiUrl: string }) {
  const params = new URLSearchParams(location.search);
  const [tab, setTab] = useState<Tab>(() => (TABS.some(([id]) => id === params.get("tab")) ? (params.get("tab") as Tab) : "notes"));
  const [notes, setNotes] = useState<Note[]>([]);
  const [dailies, setDailies] = useState<Note[]>([]);
  const [tags, setTags] = useState<{ tag: string; count: number }[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tag, setTag] = useState<string | null>(params.get("tag"));
  const [openId, setOpenId] = useState<string | null>(params.get("note"));
  const [openNote, setOpenNote] = useState<Note | null>(null);
  /** The bookmark or inbox entry a search result pointed at. */
  const [found, setFound] = useState<string | null>(params.get("item"));
  const [inboxOpen, setInboxOpen] = useState(0);
  const [title, setTitle] = useState("");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The list steps aside while writing. */
  const [wide, setWide] = useState(() => localStorage.getItem(WIDE) === "1");

  /** Keeps the address in step with what is shown, so a reload or a shared link lands in the same place. */
  const sync = useCallback((next: { tab?: Tab; note?: string | null; tag?: string | null }) => {
    const u = new URLSearchParams();
    const shown = next.tab ?? "notes";
    if (shown !== "notes") u.set("tab", shown);
    if (next.note) u.set("note", next.note);
    if (next.tag) u.set("tag", next.tag);
    history.replaceState(null, "", `/knowledge${u.size ? `?${u}` : ""}`);
  }, []);

  const load = useCallback(async () => {
    const [n, d, tg, p, i] = await Promise.all([
      api<Page<Note>>(apiUrl, `/v1/notes?limit=100&daily=exclude${tag ? `&tag=${encodeURIComponent(tag)}` : ""}`),
      api<Page<Note>>(apiUrl, "/v1/notes?limit=7&daily=only"),
      api<{ items: { tag: string; count: number }[] }>(apiUrl, "/v1/notes/tags"),
      api<Page<Project>>(apiUrl, "/v1/projects?status=active,planned,paused&limit=200"),
      api<{ open: number }>(apiUrl, "/v1/inbox?limit=1"),
    ]);
    setNotes(n.items);
    setDailies(d.items);
    setTags(tg.items);
    setProjects(p.items);
    setInboxOpen(i.open);
  }, [apiUrl, tag]);

  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
  }, [load]);

  // The open note is read by id, so a note that is not in the list (a daily note, a link target) opens as well.
  const loadOpen = useCallback(async () => {
    if (!openId) return setOpenNote(null);
    setOpenNote(await api<Note>(apiUrl, `/v1/notes/${openId}`));
  }, [apiUrl, openId]);
  useEffect(() => {
    loadOpen().catch((e) => {
      setOpenNote(null);
      if (e instanceof ApiError && e.status === 404) setOpenId(null);
      else setError(errorText(e));
    });
  }, [loadOpen]);

  // Search as you type; the last request wins.
  useEffect(() => {
    if (!q.trim()) return setHits(null);
    let current = true;
    const timer = setTimeout(() => {
      api<{ items: SearchHit[] }>(apiUrl, `/v1/search?q=${encodeURIComponent(q)}`)
        .then((r) => current && setHits(r.items))
        .catch((e) => current && setError(errorText(e)));
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, apiUrl]);

  const open = (id: string | null) => {
    setTab("notes");
    setOpenId(id);
    sync({ note: id, tag });
  };
  const pickTab = (next: Tab) => {
    setTab(next);
    sync({ tab: next, note: next === "notes" ? openId : null, tag: next === "notes" ? tag : null });
  };
  const filterTag = (next: string | null) => {
    setTab("notes");
    setTag(next);
    setOpenId(null);
    sync({ tag: next });
  };

  /** Follows a [[link]]: opens the note with that title, or makes it when there is none yet. */
  const followTitle = useCallback(async (wanted: string) => {
    setError(null);
    try {
      let n: Note;
      try {
        n = await api<Note>(apiUrl, `/v1/notes/by-title?title=${encodeURIComponent(wanted)}`);
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) throw e;
        n = await api<Note>(apiUrl, "/v1/notes", { method: "POST", json: { title: wanted } });
        await load();
      }
      open(n.id);
    } catch (e) {
      setError(errorText(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiUrl, load]);

  // A [[link]] opened from outside (/knowledge?title=...).
  useEffect(() => {
    const wanted = new URLSearchParams(location.search).get("title");
    if (wanted) void followTitle(wanted);
  }, [followTitle]);

  async function today() {
    setError(null);
    try {
      const n = await api<Note>(apiUrl, `/v1/notes/daily/${localDate()}`);
      await load();
      open(n.id);
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const n = await api<Note>(apiUrl, "/v1/notes", { method: "POST", json: { title } });
      setTitle("");
      await load();
      open(n.id);
    } catch (err) {
      setError(errorText(err));
    }
  }

  const goHit = (e: { preventDefault(): void }, h: SearchHit) => {
    e.preventDefault();
    setQ("");
    if (h.kind === "note") open(h.id);
    else if (h.kind === "bookmark") (setFound(h.id), pickTab("bookmarks"));
    else if (h.kind === "inbox") (setFound(h.id), pickTab("inbox"));
    else location.assign(hitHref(h));
  };

  return (
    <div className="stack">
      <h1>{t("Knowledge", "Wissen")}</h1>
      <input type="search" aria-label={t("Search everything", "Alles durchsuchen")} placeholder={t("Search everything …", "Alles durchsuchen …")} value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <div className="error" role="alert">{error}</div>}

      {hits && (
        <div className="card" role="region" aria-label={t("Search results", "Suchergebnisse")}>
          {hits.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{t("Nothing found.", "Nichts gefunden.")}</p>}
          {hits.map((h) => (
            <a key={`${h.kind}-${h.id}`} className="hit" href={hitHref(h)} onClick={(e) => goHit(e, h)}>
              <span className="row"><span className="chip">{KIND[h.kind]}</span><span>{h.title}</span></span>
              {h.snippet && <span className="small muted">{h.snippet}</span>}
            </a>
          ))}
        </div>
      )}

      <div className="tabs" role="tablist" aria-label={t("Section", "Bereich")}>
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => pickTab(id)}>
            {label}
            {id === "inbox" && inboxOpen > 0 && <span className="badge" aria-label={t(`${inboxOpen} open`, `${inboxOpen} offen`)}>{inboxOpen}</span>}
          </button>
        ))}
      </div>

      {tab === "inbox" && <Inbox key={found} found={found} apiUrl={apiUrl} projects={projects} onChanged={load} onOpenNote={open} />}
      {tab === "bookmarks" && <Bookmarks key={found} found={found} apiUrl={apiUrl} onChanged={load} />}

      {tab === "notes" && (
        <div className={openNote && wide ? "split wide" : "split"}>
          <div className={`stack${openNote ? " hide-narrow" : ""}`} hidden={!!openNote && wide}>
            <div className="row">
              <button type="button" className="btn" onClick={today}>{t("Today", "Heute")}</button>
              <form className="row" onSubmit={create} style={{ flex: 1, flexWrap: "nowrap" }}>
                <input aria-label={t("New note", "Neue Notiz")} placeholder={t("New note …", "Neue Notiz …")} value={title} onChange={(e) => setTitle(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
                <button className="btn pri" type="submit" disabled={!title.trim()}>{t("Create", "Anlegen")}</button>
              </form>
            </div>
            {tags.length > 0 && (
              <div className="chips" role="group" aria-label="Tags">
                {tags.map((x) => (
                  <button key={x.tag} type="button" className="chip" aria-pressed={tag === x.tag} onClick={() => filterTag(tag === x.tag ? null : x.tag)}>#{x.tag} · {x.count}</button>
                ))}
              </div>
            )}
            <div className="card">
              {notes.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{tag ? t(`No notes with #${tag}.`, `Keine Notizen mit #${tag}.`) : t("No notes yet.", "Noch keine Notizen.")}</p>}
              {notes.map((n) => <NoteItem key={n.id} note={n} current={n.id === openId} projects={projects} onOpen={open} />)}
            </div>
            {!tag && dailies.length > 0 && (
              <>
                <h2>{t("Daily notes", "Tagesnotizen")}</h2>
                <div className="card">{dailies.map((n) => <NoteItem key={n.id} note={n} current={n.id === openId} projects={projects} onOpen={open} />)}</div>
              </>
            )}
          </div>

          {openNote && (
            <NoteEditor
              key={openNote.id}
              apiUrl={apiUrl}
              note={openNote}
              projects={projects}
              titles={[...notes, ...dailies].filter((n) => n.id !== openNote.id).map((n) => n.title)}
              wide={wide}
              onWide={(w) => { setWide(w); localStorage.setItem(WIDE, w ? "1" : "0"); }}
              onClose={() => open(null)}
              onChanged={async () => { await Promise.all([load(), loadOpen()]); }}
              onDeleted={async () => {
                open(null);
                await load();
              }}
              onFollow={followTitle}
              onTag={filterTag}
              onOpen={open}
            />
          )}
        </div>
      )}
    </div>
  );
}

function NoteItem({ note, current, projects, onOpen }: { note: Note; current: boolean; projects: Project[]; onOpen: (id: string) => void }) {
  return (
    <button type="button" className="note-item" aria-current={current ? "true" : undefined} onClick={() => onOpen(note.id)}>
      <span>{note.title}</span>
      <span className="small muted">
        {note.dailyDate ? t("Daily note", "Tagesnotiz") : projects.find((p) => p.id === note.projectId)?.name ?? t("no project", "ohne Projekt")} · {new Date(note.updatedAt).toLocaleDateString(locale)}
        {note.tags.length > 0 && ` · ${note.tags.map((x) => `#${x}`).join(" ")}`}
      </span>
    </button>
  );
}

function NoteEditor({ apiUrl, note, projects, titles, wide, onWide, onClose, onChanged, onDeleted, onFollow, onTag, onOpen }: {
  apiUrl: string; note: Note; projects: Project[]; titles: string[]; wide: boolean; onWide: (wide: boolean) => void; onClose: () => void; onChanged: () => Promise<void>; onDeleted: () => Promise<void>;
  onFollow: (title: string) => void; onTag: (tag: string | null) => void; onOpen: (id: string) => void;
}) {
  const [links, setLinks] = useState<NoteLinks | null>(null);
  // Links and backlinks follow what was saved, so they are read again after every save.
  useEffect(() => {
    let current = true;
    api<NoteLinks>(apiUrl, `/v1/notes/${note.id}/links`).then((l) => current && setLinks(l)).catch(() => current && setLinks(null));
    return () => { current = false; };
  }, [apiUrl, note.id, note.updatedAt]);

  const [draft, setDraft] = useState({ title: note.title, body: note.body, projectId: note.projectId ?? "" });
  /** null until the editor has said whether it can keep everything in this note. */
  const [raw, setRaw] = useState<boolean | null>(null);
  const [kept, setKept] = useState(true);
  useEffect(() => {
    let current = true;
    Promise.all([import("./noteMarkdown"), import("./NoteBody")]).then(([m]) => {
      if (!current) return;
      const ok = m.survivesEditor(note.body);
      setKept(ok);
      setRaw(!ok);
    }, () => current && setRaw(true)); // offline without the editor: the text itself still works
    return () => { current = false; };
    // Only when the note is opened: while writing, nobody wants the view to change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const showText = async () => {
    if (!raw) return setRaw(true);
    try {
      const [m] = await Promise.all([import("./noteMarkdown"), import("./NoteBody")]);
      setKept(m.survivesEditor(draft.body));
      setRaw(false);
    } catch {
      setError(t("The editor could not be loaded. Please reload the page.", "Der Editor konnte nicht geladen werden. Bitte lade die Seite neu."));
    }
  };
  const [state, setState] = useState<"saved" | "saving" | "error">("saved");
  const [error, setError] = useState<string | null>(null);
  const dirty = draft.title !== note.title || draft.body !== note.body || draft.projectId !== (note.projectId ?? "");

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // The text and the project are saved by themselves. The title is not: every other note that links here is changed with it.
  const latest = useRef({ draft, note, gone: false });
  latest.current = { ...latest.current, draft, note };
  const loose = draft.body !== note.body || draft.projectId !== (note.projectId ?? "");
  useEffect(() => {
    if (!loose || state !== "saved") return;
    const timer = setTimeout(() => void save(undefined, note.title), AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.body, draft.projectId, loose, state]);
  // After a failure the next change tries again, not a loop.
  useEffect(() => setState((s) => (s === "error" ? "saved" : s)), [draft.body, draft.projectId]);
  // Leaving within that second and a half loses nothing either.
  useEffect(() => () => {
    const { draft: d, note: n, gone } = latest.current;
    if (!gone && (d.body !== n.body || d.projectId !== (n.projectId ?? ""))) void api(apiUrl, `/v1/notes/${n.id}`, { method: "PATCH", json: { body: d.body, projectId: d.projectId || null } }).catch(() => undefined);
  }, [apiUrl]);

  async function save(e?: FormEvent, title = draft.title) {
    e?.preventDefault();
    setState("saving");
    setError(null);
    try {
      await api(apiUrl, `/v1/notes/${note.id}`, { method: "PATCH", json: { title, body: draft.body, projectId: draft.projectId || null } });
      await onChanged();
      setState("saved");
    } catch (err) {
      setError(errorText(err));
      setState("error");
    }
  }

  async function remove() {
    if (!window.confirm(t("Delete this note?", "Notiz löschen?"))) return;
    latest.current.gone = true;
    try {
      await api(apiUrl, `/v1/notes/${note.id}`, { method: "DELETE" });
      await onDeleted();
    } catch (err) {
      latest.current.gone = false;
      setError(errorText(err));
    }
  }

  return (
    <form className="stack card editor" onSubmit={save} onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "s" && (e.preventDefault(), save())}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button type="button" className="btn show-narrow" onClick={onClose}>{t("← Back", "← Zurück")}</button>
        <button type="button" className="btn show-wide" aria-pressed={wide} onClick={() => onWide(!wide)}>{wide ? t("Show list", "Liste zeigen") : t("Hide list", "Liste ausblenden")}</button>
        <span className="small muted" role="status">{state === "saving" ? t("Saving …", "Speichert …") : dirty ? t("Not saved", "Nicht gespeichert") : t("Saved", "Gespeichert")}</span>
      </div>
      <input className="notetitle" aria-label={t("Title", "Titel")} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
      <select aria-label={t("Project", "Projekt")} value={draft.projectId} onChange={(e) => setDraft({ ...draft, projectId: e.target.value })}>
        <option value="">{t("No project", "Ohne Projekt")}</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {raw === null && <p className="muted small" role="status" style={{ minHeight: "60dvh" }}>{t("Loading …", "Lädt …")}</p>}
      {raw === true && <textarea className="mono body" aria-label={t("Content (Markdown)", "Inhalt (Markdown)")} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} placeholder={t("Markdown: # heading, **bold**, - list, `code`", "Markdown: # Überschrift, **fett**, - Liste, `code`")} />}
      {raw === false && (
        <Suspense fallback={<p className="muted small" style={{ minHeight: "60dvh" }}>{t("Loading …", "Lädt …")}</p>}>
          <NoteBody value={draft.body} titles={titles} onChange={(body) => setDraft((d) => ({ ...d, body }))} onFollow={onFollow} />
        </Suspense>
      )}
      {raw !== null && (
        <div className="row small muted">
          <button type="button" className="btn" onClick={() => void showText()}>{raw ? t("Formatted view", "Formatierte Ansicht") : t("Edit as Markdown", "Als Markdown bearbeiten")}</button>
          {raw && !kept && <span style={{ flex: 1, minWidth: 200 }}>{t("This note uses Markdown that the formatted view does not know (HTML or link references, for example). There, that part would be changed when you save.", "Diese Notiz nutzt Markdown, das die formatierte Ansicht nicht kennt (zum Beispiel HTML oder Link-Referenzen). Dort würde dieser Teil beim Speichern verändert.")}</span>}
        </div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      {note.tags.length > 0 && (
        <div className="chips" aria-label={t("Tags of this note", "Tags dieser Notiz")}>
          {note.tags.map((x) => <button key={x} type="button" className="chip" onClick={() => onTag(x)}>#{x}</button>)}
        </div>
      )}
      {links && <NoteGraph title={note.title} links={links} onOpen={onOpen} />}
      {links && links.outgoing.length > 0 && (
        <div>
          <h2>{t("Links", "Verweise")}</h2>
          <div className="linklist">
            {links.outgoing.map((l) => (
              <button key={l.title} type="button" onClick={() => (l.noteId ? onOpen(l.noteId) : onFollow(l.title))}>
                {l.title}{l.noteId ? "" : t(" (not created yet)", " (noch nicht angelegt)")}
              </button>
            ))}
          </div>
        </div>
      )}
      {links && links.backlinks.length > 0 && (
        <div>
          <h2>{t("Links to this note", "Verweise auf diese Notiz")}</h2>
          <div className="linklist">
            {links.backlinks.map((l) => <button key={l.id} type="button" onClick={() => onOpen(l.id)}>{l.title}</button>)}
          </div>
        </div>
      )}
      <div className="row">
        <button className="btn pri" type="submit" disabled={!dirty || !draft.title.trim() || state === "saving"}>{t("Save", "Speichern")}</button>
        <button className="btn" type="button" onClick={remove}>{t("Delete", "Löschen")}</button>
      </div>
    </form>
  );
}
