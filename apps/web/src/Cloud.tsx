// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { api, errorText, formatTimestamp, type Area, type CloudAccount, type CloudMetric, type CloudProvider } from "./api";
import { locale, t } from "./i18n";

const number = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n);

function Bar({ m }: { m: CloudMetric }) {
  const pct = m.percent;
  const level = pct === null ? "" : pct >= 95 ? "crit" : pct >= 80 ? "warn" : "";
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <span>{m.label}</span>
        <span className="small muted">{number(m.value)}{m.effectiveLimit ? t(` of ${number(m.effectiveLimit)}`, ` von ${number(m.effectiveLimit)}`) : ""} {m.unit}{pct !== null ? ` · ${number(pct)} %` : ""}</span>
      </div>
      {pct !== null && (
        <div className={`meter ${level}`} role="meter" aria-label={m.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)}>
          <span style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
      )}
      {m.breakdown && m.breakdown.length > 0 && (
        <div className="small muted">{m.breakdown.map((b) => `${b.name}: ${number(b.value)}`).join(" · ")}</div>
      )}
    </div>
  );
}

/** Cloud accounts grouped by the person's own areas. Each account's provider is a plugin; nothing is predefined. */
export function Cloud({ apiUrl }: { apiUrl: string }) {
  const [accounts, setAccounts] = useState<CloudAccount[]>([]);
  const [providers, setProviders] = useState<CloudProvider[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [a, p, ar] = await Promise.all([api<{ items: CloudAccount[] }>(apiUrl, "/v1/cloud/accounts"), api<{ items: CloudProvider[] }>(apiUrl, "/v1/cloud/providers"), api<Area[]>(apiUrl, "/v1/areas")]);
    setAccounts(a.items);
    setProviders(p.items);
    setAreas(ar);
  }, [apiUrl]);

  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
  }, [load]);

  const groups = useMemo(() => {
    const out: { key: string; title: string; items: CloudAccount[] }[] = [];
    for (const area of areas) out.push({ key: area.id, title: area.name, items: accounts.filter((a) => a.areaId === area.id) });
    out.push({ key: "none", title: areas.length ? t("No area", "Ohne Bereich") : "", items: accounts.filter((a) => !a.areaId || !areas.some((x) => x.id === a.areaId)) });
    return out.filter((g) => g.items.length > 0);
  }, [accounts, areas]);

  async function run(id: string, action: () => Promise<unknown>) {
    setError(null);
    setBusy(id);
    try {
      await action();
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1 style={{ margin: 0 }}>{t("Cloud usage", t("Cloud usage", "Cloud-Verbrauch"))}</h1>
        <button type="button" className="btn pri" onClick={() => setAdding(!adding)}>{adding ? t("Close", "Schließen") : t("Add account", "Konto hinzufügen")}</button>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {adding && <AccountForm apiUrl={apiUrl} providers={providers} areas={areas} onDone={async () => { setAdding(false); await load(); }} />}
      {accounts.length === 0 && !adding && <p className="muted">{t("No accounts yet. An account reads through a provider plugin how much of your quotas is used and warns at 80 % and 95 %.", t("No accounts yet. An account reads through a provider plugin how much of your quotas is used and warns at 80 % and 95 %.", "Noch keine Konten. Ein Konto liest über ein Anbieter-Plugin, wie viel von deinen Kontingenten verbraucht ist, und warnt bei 80 % und 95 %."))}</p>}
      {groups.map((g) => (
        <section key={g.key} className="stack">
          {g.title && <h2 style={{ margin: "8px 0 0" }}>{g.title}</h2>}
          {g.items.map((a) => (
            <div key={a.id} className="card editor stack">
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
                <div>
                  <strong>{a.name}</strong>{!a.enabled && <span className="chip" style={{ marginLeft: 8 }}>{t("paused", t("paused", "pausiert"))}</span>}
                  <div className="small muted">{a.providerName}{a.accountLabel ? ` · ${a.accountLabel}` : ""}{a.plan ? ` · ${a.plan}` : ""}{a.approximate ? t(" · estimates", " · Schätzwerte") : ""}</div>
                </div>
              </div>
              {a.error && <div className="error" role="alert">{t("Last fetch failed:", "Letzter Abruf fehlgeschlagen:")} {a.error}</div>}
              {a.metrics.map((m) => <Bar key={m.key} m={m} />)}
              {a.metrics.length === 0 && !a.error && <p className="muted" style={{ margin: 0 }}>{t("No values yet.", t("No values yet.", "Noch keine Werte."))}</p>}
              <div className="small muted">
                {a.fetchedAt ? t(`As of ${formatTimestamp(a.fetchedAt)}`, `Stand ${formatTimestamp(a.fetchedAt)}`) : t("Never fetched", "Noch nie abgerufen")}
                {a.periodFrom && a.periodTo ? ` · ${t("Period", "Zeitraum")} ${formatTimestamp(a.periodFrom).split(",")[0]} – ${formatTimestamp(a.periodTo).split(",")[0]}` : ""}
              </div>
              <div className="row">
                <button type="button" className="btn" disabled={busy === a.id} onClick={() => void run(a.id, () => api(apiUrl, `/v1/cloud/accounts/${a.id}/sync`, { method: "POST", json: {} }))}>{busy === a.id ? t("Fetching …", "Ruft ab …") : t("Refresh", "Aktualisieren")}</button>
                <button type="button" className="btn" onClick={() => setEditing(editing === a.id ? null : a.id)}>{editing === a.id ? t("Close", "Schließen") : t("Edit", "Bearbeiten")}</button>
                <button type="button" className="btn" disabled={busy === a.id} onClick={() => void run(a.id, () => api(apiUrl, `/v1/cloud/accounts/${a.id}`, { method: "PATCH", json: { enabled: !a.enabled } }))}>{a.enabled ? t("Pause", "Pausieren") : t("Resume", "Fortsetzen")}</button>
                <button type="button" className="btn" disabled={busy === a.id} onClick={() => { if (confirm(t(`Remove account “${a.name}”? The stored credentials are deleted.`, `Konto „${a.name}“ entfernen? Die gespeicherten Zugangsdaten werden gelöscht.`))) void run(a.id, () => api(apiUrl, `/v1/cloud/accounts/${a.id}`, { method: "DELETE" })); }}>{t("Remove", t("Remove", "Entfernen"))}</button>
              </div>
              {editing === a.id && <AccountForm apiUrl={apiUrl} providers={providers} areas={areas} existing={a} onDone={async () => { setEditing(null); await load(); }} />}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function AccountForm({ apiUrl, providers, areas, existing, onDone }: { apiUrl: string; providers: CloudProvider[]; areas: Area[]; existing?: CloudAccount; onDone: () => Promise<void> }) {
  const [providerId, setProviderId] = useState(existing?.provider ?? providers[0]?.id ?? "");
  const provider = providers.find((p) => p.id === providerId);
  const [name, setName] = useState(existing?.name ?? "");
  const [areaId, setAreaId] = useState(existing?.areaId ?? "");
  const [day, setDay] = useState(String(existing?.periodStartDay ?? 1));
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(existing?.credentials ?? {}).map(([k, c]) => [k, c.value ?? ""])));
  const [limits, setLimits] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(existing?.limits ?? {}).map(([k, v]) => [k, String(v)])));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!providerId && providers[0]) setProviderId(providers[0].id);
  }, [providers, providerId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!provider) return;
    setError(null);
    setBusy(true);
    try {
      if (existing) {
        const credentials: Record<string, string | null> = {};
        for (const f of provider.fields) {
          const v = values[f.key] ?? "";
          const old = existing.credentials[f.key];
          if (f.secret) {
            if (v !== "") credentials[f.key] = v; // empty keeps the stored secret
          } else if (v !== (old?.value ?? "")) credentials[f.key] = v === "" ? null : v;
        }
        const limitPatch: Record<string, number | null> = {};
        for (const m of existing.metrics) {
          const raw = (limits[m.key] ?? "").trim().replace(",", ".");
          if (raw === "") {
            if (existing.limits[m.key] !== undefined) limitPatch[m.key] = null;
          } else if (Number(raw) !== existing.limits[m.key]) limitPatch[m.key] = Number(raw);
        }
        await api(apiUrl, `/v1/cloud/accounts/${existing.id}`, { method: "PATCH", json: { name: name.trim(), areaId: areaId || null, periodStartDay: Number(day), ...(Object.keys(credentials).length ? { credentials } : {}), ...(Object.keys(limitPatch).length ? { limits: limitPatch } : {}) } });
      } else {
        const credentials = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim() !== ""));
        await api(apiUrl, "/v1/cloud/accounts", { method: "POST", json: { provider: providerId, name: name.trim(), areaId: areaId || null, credentials, periodStartDay: Number(day) } });
      }
      await onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit} style={{ borderTop: existing ? "1px solid var(--line)" : undefined, paddingTop: existing ? 12 : 0 }}>
      {!existing && (
        <label className="stack" style={{ gap: 4 }}>
          <span className="small muted">{t("Provider plugin", t("Provider plugin", "Anbieter-Plugin"))}</span>
          <select aria-label={t("Provider plugin", t("Provider plugin", "Anbieter-Plugin"))} value={providerId} onChange={(e) => { setProviderId(e.target.value); setValues({}); }}>
            {providers.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
          </select>
        </label>
      )}
      <input aria-label={t("Account name", t("Account name", "Name des Kontos"))} placeholder={t("Name, for example hosting client A", t("Name, for example hosting client A", "Name, z. B. Hosting Kunde A"))} value={name} onChange={(e) => setName(e.target.value)} />
      <select aria-label={t("Area", t("Area", "Bereich"))} value={areaId} onChange={(e) => setAreaId(e.target.value)}>
        <option value="">{t("No area", t("No area", "Ohne Bereich"))}</option>
        {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      {provider?.fields.map((f) => (
        <label key={f.key} className="stack" style={{ gap: 4 }}>
          <span className="small">{f.label}{f.required ? "" : " (optional)"}</span>
          {f.multiline ? (
            <textarea aria-label={f.label} rows={4} spellCheck={false} className="mono" value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
          ) : (
            <input aria-label={f.label} type={f.secret ? "password" : "text"} autoComplete="off" spellCheck={false} placeholder={f.secret && existing?.credentials[f.key]?.set ? t("stored – leave empty to keep", "gespeichert – leer lassen zum Behalten") : ""} value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
          )}
          {f.help && <span className="small muted">{f.help}</span>}
        </label>
      ))}
      <label className="stack" style={{ gap: 4 }}>
        <span className="small">{t("Billing period starts on day (1–28)", t("Billing period starts on day (1–28)", "Abrechnungszeitraum beginnt am Tag (1–28)"))}</span>
        <input aria-label={t("Start day", t("Start day", "Starttag"))} inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value.replace(/\D/g, ""))} />
      </label>
      {existing && existing.metrics.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="small">{t("Own limits (empty = the provider’s limit)", t("Own limits (empty = the provider’s limit)", "Eigene Limits (leer = Limit des Anbieters)"))}</span>
          {existing.metrics.map((m) => (
            <label key={m.key} className="row" style={{ flexWrap: "nowrap" }}>
              <span style={{ flex: 1 }}>{m.label} ({m.unit || "—"})</span>
              <input aria-label={t(`Limit ${m.label}`, `Limit ${m.label}`)} inputMode="decimal" style={{ width: 120 }} placeholder={m.limit ? String(m.limit) : t("no limit", "kein Limit")} value={limits[m.key] ?? ""} onChange={(e) => setLimits({ ...limits, [m.key]: e.target.value })} />
            </label>
          ))}
        </div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      <div><button className="btn pri" type="submit" disabled={busy || !name.trim() || !provider}>{busy ? t("Checking …", "Prüft …") : existing ? t("Save", "Speichern") : t("Check connection and add", "Verbindung prüfen und hinzufügen")}</button></div>
    </form>
  );
}
