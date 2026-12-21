// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { api, CATEGORY_LABELS, errorText, formatTimestamp, safeHref, type AppNotification, type EmailDelivery, type NotificationPreferences } from "./api";

/** Inbox, switches per category and channel, and the e-mail log. */
export function Notifications({ apiUrl }: { apiUrl: string }) {
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [deliveries, setDeliveries] = useState<EmailDelivery[]>([]);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    const [n, p, d] = await Promise.all([
      api<{ items: AppNotification[]; unread: number }>(apiUrl, "/v1/notifications"),
      api<NotificationPreferences>(apiUrl, "/v1/notifications/preferences"),
      api<{ items: EmailDelivery[] }>(apiUrl, "/v1/notifications/deliveries"),
    ]);
    setItems(n.items);
    setUnread(n.unread);
    setPrefs(p);
    setDeliveries(d.items);
  }
  useEffect(() => {
    load().catch((e) => setNotice({ ok: false, text: errorText(e) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(fn: () => Promise<unknown>, okText?: string) {
    setNotice(null);
    try {
      await fn();
      await load();
      if (okText) setNotice({ ok: true, text: okText });
    } catch (e) {
      setNotice({ ok: false, text: errorText(e) });
    }
  }

  const markRead = (ids?: string[]) => run(() => api(apiUrl, "/v1/notifications/read", { method: "POST", json: ids ? { ids } : {} }));
  const toggle = (category: string, channel: "app" | "email", enabled: boolean) =>
    run(() => api(apiUrl, "/v1/notifications/preferences", { method: "PATCH", json: { category, channel, enabled } }));
  const testMail = () =>
    run(async () => {
      const r = await api<{ sent: boolean }>(apiUrl, "/v1/notifications/test-email", { method: "POST" });
      if (!r.sent) throw new Error("E-Mails werden nur protokolliert (MAIL_DRIVER=log), nicht versendet.");
    }, "Testmail gesendet. Sieh in deinem Postfach nach.");

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1 style={{ margin: 0 }}>Benachrichtigungen</h1>
        <button type="button" className="btn" disabled={unread === 0} onClick={() => void markRead()}>Alle gelesen</button>
      </div>
      {notice && <div className={notice.ok ? "chip ok" : "error"} role={notice.ok ? "status" : "alert"}>{notice.text}</div>}

      <section className="card" aria-label="Posteingang">
        {items?.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>Nichts Neues. Hier erscheint, was GitHub und Quarterdeck dir melden.</p>}
        {items?.map((n) => {
          const href = n.link ? safeHref(n.link) : undefined;
          return (
            <div key={n.id} style={{ padding: "12px 16px", borderTop: "1px solid var(--line)", opacity: n.readAt ? 0.65 : 1 }} className="stack">
              <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                <div style={{ overflowWrap: "anywhere", minWidth: 0, flex: 1 }}>
                  <strong>{n.title}</strong>
                  <div className="small muted">{n.body}</div>
                </div>
                {!n.readAt && <button type="button" className="btn" onClick={() => void markRead([n.id])}>Gelesen</button>}
              </div>
              <div className="row small muted" style={{ gap: 8 }}>
                <span>{formatTimestamp(n.createdAt)}</span>
                {href && <a href={href} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>Öffnen</a>}
              </div>
            </div>
          );
        })}
      </section>

      {prefs && (
        <section className="card" style={{ padding: 16 }} aria-label="Einstellungen">
          <h2 style={{ marginTop: 0 }}>Wohin?</h2>
          {!prefs.mailSends && <p className="muted small">E-Mails werden noch nicht versendet: <code>MAIL_DRIVER</code> steht auf <code>log</code>. Trage SMTP, Resend oder Postmark in der Konfiguration der Instanz ein.</p>}
          <div className="stack">
            {prefs.categories.map((c) => {
              const label = CATEGORY_LABELS[c.category] ?? { title: c.category, text: "" };
              return (
                <div key={c.category} className="stack" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                  <div>{label.title}</div>
                  {label.text && <div className="small muted">{label.text}</div>}
                  <div className="row">
                    <label className="row" style={{ minHeight: 44, gap: 8 }}>
                      <input type="checkbox" checked={c.app} onChange={(e) => void toggle(c.category, "app", e.target.checked)} />
                      In der App
                    </label>
                    <label className="row" style={{ minHeight: 44, gap: 8 }}>
                      <input type="checkbox" checked={c.email} onChange={(e) => void toggle(c.category, "email", e.target.checked)} />
                      Per E-Mail
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button type="button" className="btn" onClick={() => void testMail()}>Testmail an mich</button>
          </div>
        </section>
      )}

      {deliveries.length > 0 && (
        <details className="card" style={{ padding: 16 }}>
          <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Versandprotokoll</summary>
          <div className="stack" style={{ marginTop: 8 }}>
            {deliveries.map((d) => (
              <div key={d.id} className="small" style={{ overflowWrap: "anywhere" }}>
                <span className={d.status === "sent" ? "chip ok" : d.status === "failed" ? "chip warn" : "chip"}>{d.status === "sent" ? "gesendet" : d.status === "failed" ? "fehlgeschlagen" : "nicht gesendet"}</span>{" "}
                {d.title} <span className="muted">· {formatTimestamp(d.createdAt)}</span>
                {d.error && <div className="muted">{d.error}</div>}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
