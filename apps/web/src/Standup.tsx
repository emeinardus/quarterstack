// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState } from "react";
import { api, errorText, type StandupDay } from "./api";
import { refreshGitHub } from "./autoRefresh";
import { copyText } from "./browser";
import { t } from "./i18n";
import { dayText, dayTitle, detail, groups, NOTHING } from "./standupText";

const RANGES: [days: number, label: string][] = [
  [2, t("Today and yesterday", "Heute und gestern")],
  [3, t("Last 3 days", "Letzte 3 Tage")],
  [7, t("Last week", "Letzte Woche")],
  [31, t("Last month", "Letzter Monat")],
];
const CHOICE = "qd.standup-days";

/** Every day is a card of its own and stays, so older days can be looked up. */
export function Standup({ apiUrl }: { apiUrl: string }) {
  const [range, setRange] = useState(() => {
    const saved = Number(localStorage.getItem(CHOICE));
    return RANGES.some(([d]) => d === saved) ? saved : 3;
  });
  const [today, setToday] = useState("");
  const [days, setDays] = useState<StandupDay[] | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const read = useCallback((query: string) => api<{ today: string; days: StandupDay[] }>(apiUrl, `/v1/reports/standup/days?${query}`), [apiUrl]);
  const load = useCallback(async (refresh = false) => {
    const r = await read(`days=${range}${refresh ? "&refresh=true" : ""}`);
    setToday(r.today);
    setDays(r.days);
  }, [read, range]);

  useEffect(() => {
    let current = true;
    setDays(null);
    setError(null);
    load()
      // Pull requests come from the copy of GitHub, which may be old.
      .then(async () => { if ((await refreshGitHub(apiUrl)) && current) await load(true); })
      .catch((e) => current && setError(errorText(e)));
    return () => { current = false; };
  }, [load, apiUrl]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const older = () => run(async () => {
    const more = await read(`days=${Math.max(range, 7)}&before=${days!.at(-1)!.date}`);
    setDays([...days!, ...more.days]);
  });
  const copy = (key: string, text: string) => copyText(text).then(() => setCopied(key), () => setError(t("Copying was blocked by the browser.", "Der Browser hat das Kopieren blockiert.")));

  return (
    <div className="stack">
      <h1>Standup</h1>
      <div className="row">
        <select style={{ flex: "1 1 200px", width: "auto", maxWidth: 320 }} aria-label={t("Time span", "Zeitraum")} value={range} onChange={(e) => { localStorage.setItem(CHOICE, e.target.value); setRange(Number(e.target.value)); }}>
          {RANGES.map(([d, label]) => <option key={d} value={d}>{label}</option>)}
        </select>
        <button type="button" className="btn pri" disabled={!days} onClick={() => void copy("all", days!.slice(0, range).filter((d) => d.entries.length > 0).map((d) => dayText(d, today)).join("\n\n") || NOTHING)}>{copied === "all" ? t("Copied", "Kopiert") : t("Copy all", "Alles kopieren")}</button>
        <button type="button" className="btn" disabled={busy || !days} onClick={() => void run(() => load(true))}>{t("Refresh", "Aktualisieren")}</button>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {!days && !error && <p className="muted" role="status">{t("Looking up what you did …", "Schaue nach, was du gemacht hast …")}</p>}
      {days?.map((d) => (
        <section key={d.date} className="card day" aria-label={dayTitle(d.date, today)}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2>{dayTitle(d.date, today)}</h2>
            {d.entries.length > 0 && <button type="button" className="btn" onClick={() => void copy(d.date, dayText(d, today))}>{copied === d.date ? t("Copied", "Kopiert") : t("Copy", "Kopieren")}</button>}
          </div>
          {d.entries.length === 0 && <p className="muted" style={{ margin: 0 }}>{NOTHING}</p>}
          {groups(d).map((g) => (
            <div key={g.kind}>
              <h3>{g.title}</h3>
              <ul>
                {g.entries.map((e) => (
                  <li key={e.id}>
                    {e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.text}</a> : e.text}
                    {detail(e) && <span className="small muted"> {detail(e)}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {!d.complete && <p className="small muted" style={{ margin: 0 }}>{t("GitHub did not answer for every repository, so commits may be missing. They are looked up again next time.", "GitHub hat nicht für jedes Repository geantwortet, es können Commits fehlen. Beim nächsten Mal wird erneut nachgesehen.")}</p>}
        </section>
      ))}
      {days && <button type="button" className="btn" disabled={busy} onClick={() => void older()}>{t("Show older days", "Ältere Tage zeigen")}</button>}
      <p className="muted small">{t("From your commits on the default branches of your chosen repositories, tasks, pull requests, posted reviews and notes. Each day is saved and stays as it was.", "Aus deinen Commits auf den Standard-Branches deiner ausgewählten Repositories, Aufgaben, Pull Requests, geposteten Reviews und Notizen. Jeder Tag wird gespeichert und bleibt, wie er war.")}</p>
    </div>
  );
}
