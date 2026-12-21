// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { api, formatTimestamp } from "./api";
import { t } from "./i18n";

interface State {
  until: string | null;
  held: number;
}

/** "Do not disturb" for a while: e-mails wait, no push; the inbox still fills. */
export function Focus({ apiUrl }: { apiUrl: string }) {
  const [state, setState] = useState<State | null>(null);
  useEffect(() => {
    api<State>(apiUrl, "/v1/focus").then(setState, () => undefined);
  }, [apiUrl]);
  const set = (minutes: number | null) => api<State>(apiUrl, "/v1/focus", { method: "PUT", json: { minutes } }).then(setState, () => undefined);
  if (!state) return null;
  return (
    <div className="row" role="group" aria-label={t("Focus block", "Fokus-Block")}>
      {state.until ? (
        <>
          <span className="chip">{t(`Focus until ${formatTimestamp(state.until)}`, `Fokus bis ${formatTimestamp(state.until)}`)}</span>
          <button type="button" className="btn" onClick={() => set(null)}>{t("End focus", "Fokus beenden")}</button>
        </>
      ) : (
        <>
          <span className="muted small">{t("Focus:", "Fokus:")}</span>
          {[30, 60, 120].map((m) => <button key={m} type="button" className="btn" onClick={() => set(m)}>{m} min</button>)}
        </>
      )}
    </div>
  );
}
