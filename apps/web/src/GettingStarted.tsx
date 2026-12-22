// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState } from "react";
import { DEMO_PREFIX, loadDemo, removeDemo, type DemoCall } from "../../../packages/core/src/demo";
import { api, errorText, type GitHubStatus, type Page, type Project } from "./api";
import { t } from "./i18n";

const HIDDEN = "qd.started.hidden";
const hidden = () => {
  try {
    return localStorage.getItem(HIDDEN) === "1";
  } catch {
    return false;
  }
};

const demoCall = (apiUrl: string): DemoCall => (path, options) => api(apiUrl, `/v1${path}`, { method: options?.method, json: options?.body });

/** The first steps on an empty instance, and the example data with its way out. Goes away once the steps are done. */
export function GettingStarted({ apiUrl, openTasks, onChange }: { apiUrl: string; openTasks: number; onChange: () => void }) {
  const [state, setState] = useState<{ own: boolean; demo: boolean; github: boolean } | null>(null);
  const [closed, setClosed] = useState(hidden);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [projects, github] = await Promise.all([api<Page<Project>>(apiUrl, "/v1/projects?limit=200"), api<GitHubStatus>(apiUrl, "/v1/github")]);
    setState({
      own: projects.items.some((p) => !p.name.startsWith(DEMO_PREFIX)),
      demo: projects.items.some((p) => p.name.startsWith(DEMO_PREFIX)),
      github: github.connections.length > 0,
    });
  }, [apiUrl]);
  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      await load().catch(() => undefined);
      onChange();
      setBusy(false);
    }
  }

  function hide() {
    try {
      localStorage.setItem(HIDDEN, "1");
    } catch {
      // without storage it is hidden until the next visit
    }
    setClosed(true);
  }

  if (!state) return null;
  const steps = [
    { done: state.own, label: t("Create a project of your own", "Lege ein eigenes Projekt an"), href: "/projects" },
    { done: state.own && openTasks > 0, label: t("Capture your first task", "Erfasse deine erste Aufgabe"), href: "/capture?kind=task" },
    { done: state.github, label: t("Connect GitHub", "Verbinde GitHub"), href: "/github" },
  ];
  const show = !closed && steps.some((s) => !s.done);
  // The way out of the demo stays even after the card was hidden.
  if (!show && !state.demo) return null;

  return (
    <section className="card" style={{ padding: 16 }} aria-labelledby="start">
      {show && (
        <>
          <h2 id="start" style={{ marginTop: 0 }}>{t("First steps", "Erste Schritte")}</h2>
          <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 4 }}>
            {steps.map((s) => (
              <li key={s.href}>
                <a href={s.href} className="row" style={{ minHeight: 44, gap: 10 }}>
                  <span aria-hidden="true">{s.done ? "✓" : "○"}</span>
                  <span className={s.done ? "muted" : undefined}>{s.label}</span>
                  {s.done && <span className="chip ok">{t("done", "erledigt")}</span>}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="row" style={{ marginTop: show ? 12 : 0 }}>
        {state.demo ? (
          <>
            {!show && <span id="start" className="muted small">{t("Example data is loaded.", "Beispieldaten sind geladen.")}</span>}
            <button type="button" className="btn" disabled={busy} onClick={() => confirm(t("Remove the example projects with their tasks and the example notes? Everything named “Demo: …” is deleted.", "Beispielprojekte mit ihren Aufgaben und Beispielnotizen entfernen? Alles mit dem Namen „Demo: …“ wird gelöscht.")) && void run(() => removeDemo(demoCall(apiUrl)))}>{t("Remove example data", "Beispieldaten entfernen")}</button>
          </>
        ) : (
          !state.own && <button type="button" className="btn" disabled={busy} onClick={() => void run(() => loadDemo(demoCall(apiUrl)))}>{busy ? t("Loading …", "Lade …") : t("Look around with example data", "Mit Beispieldaten umsehen")}</button>
        )}
        {show && <button type="button" className="btn" onClick={hide}>{t("Hide", "Ausblenden")}</button>}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
    </section>
  );
}
