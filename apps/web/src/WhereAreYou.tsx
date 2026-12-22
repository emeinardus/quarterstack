// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { api, errorText, type User } from "./api";
import { locale, t } from "./i18n";

const own = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
/** Europe/Berlin -> Berlin */
export const place = (zone: string) => (zone.split("/").at(-1) ?? zone).replaceAll("_", " ");
const clock = (zone: string) => new Date().toLocaleTimeString(locale, { timeZone: zone, hour: "2-digit", minute: "2-digit" });

/**
 * Asked once after the account was made: where are you? The device knows its time zone, so no permission to see the
 * exact position is needed, and nothing but the name of the zone leaves the device.
 */
export function WhereAreYou({ apiUrl, current, onDone }: { apiUrl: string; current: string; onDone: (user: Partial<User>) => void }) {
  const guess = own();
  const [choosing, setChoosing] = useState(false);
  const [zone, setZone] = useState(guess);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(timezone: string) {
    setBusy(true);
    setError(null);
    try {
      await api(apiUrl, "/v1/me", { method: "PATCH", json: { timezone } });
      onDone({ timezone, timezoneConfirmed: true });
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <section className="card stack" style={{ padding: 16, marginBottom: 16 }} aria-label={t("Your location", "Dein Standort")}>
      <div>
        <h2>{t(`Are you in the time zone of ${place(guess)}?`, `Bist du in der Zeitzone von ${place(guess)}?`)}</h2>
        <p className="small muted" style={{ margin: "4px 0 0" }}>
          {t(`It is ${clock(guess)} there now. Due dates, the daily digest and the standup go by it${current === guess ? "" : ` (so far: ${current})`}.`, `Dort ist es jetzt ${clock(guess)} Uhr. Fälligkeiten, Tagesüberblick und Standup richten sich danach${current === guess ? "" : ` (bisher: ${current})`}.`)}
        </p>
      </div>
      {choosing ? (
        <div className="row">
          <input style={{ flex: 1, minWidth: 200 }} aria-label={t("Time zone", "Zeitzone")} list="where-zones" value={zone} onFocus={(e) => e.target.select()} onChange={(e) => setZone(e.target.value)} />
          <datalist id="where-zones">{Intl.supportedValuesOf("timeZone").map((z) => <option key={z} value={z}>{place(z)}</option>)}</datalist>
          <button type="button" className="btn pri" disabled={busy || !zone.trim()} onClick={() => void save(zone.trim())}>{t("Save", "Speichern")}</button>
        </div>
      ) : (
        <div className="row">
          <button type="button" className="btn pri" disabled={busy} onClick={() => void save(guess)}>{t(`Yes, use ${guess}`, `Ja, ${guess} verwenden`)}</button>
          <button type="button" className="btn" disabled={busy} onClick={() => setChoosing(true)}>{t("Somewhere else", "Woanders")}</button>
        </div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
    </section>
  );
}
