// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { api, errorText } from "./api";
import { copyText } from "./browser";
import { t } from "./i18n";

/** A summary to paste into the team chat. */
export function Standup({ apiUrl }: { apiUrl: string }) {
  const [hours, setHours] = useState(24);
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setCopied(false);
    api<{ text: string }>(apiUrl, `/v1/reports/standup?since=${hours}h`).then((r) => setText(r.text), (e) => setError(errorText(e)));
  }, [apiUrl, hours]);

  return (
    <div className="stack">
      <h1>Standup</h1>
      <select aria-label={t("Time span", "Zeitraum")} value={hours} onChange={(e) => setHours(Number(e.target.value))}>
        <option value={24}>{t("Last 24 hours", "Letzte 24 Stunden")}</option>
        <option value={72}>{t("Last 3 days", "Letzte 3 Tage")}</option>
        <option value={168}>{t("Last week", "Letzte Woche")}</option>
      </select>
      <textarea aria-label="Standup" rows={14} value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" className="btn pri" style={{ alignSelf: "flex-start" }} onClick={() => copyText(text).then(() => setCopied(true), () => setError(t("Copying was blocked by the browser.", "Der Browser hat das Kopieren blockiert.")))}>{copied ? t("Copied", "Kopiert") : t("Copy", "Kopieren")}</button>
      {error && <div className="error" role="alert">{error}</div>}
      <p className="muted small">{t("Built from your tasks, notes, pull requests and posted reviews. Commits are not included.", "Aus deinen Aufgaben, Notizen, Pull Requests und geposteten Reviews. Commits sind nicht enthalten.")}</p>
    </div>
  );
}
