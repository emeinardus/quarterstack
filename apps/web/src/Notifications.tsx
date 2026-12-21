// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { currentSubscription, deviceLabel, endpointFingerprint, pushSupported, subscribeThisBrowser, type PushInfo } from "./push";
import { api, CATEGORY_LABELS, errorText, formatTimestamp, safeHref, type AppNotification, type DigestSettings, type EmailDelivery, WEEKDAY_LABELS, type NotificationPreferences } from "./api";
import { t } from "./i18n";

/** Inbox, switches per category and channel, and the e-mail log. */
export function Notifications({ apiUrl }: { apiUrl: string }) {
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [deliveries, setDeliveries] = useState<EmailDelivery[]>([]);
  const [digest, setDigest] = useState<DigestSettings | null>(null);
  const [preview, setPreview] = useState<{ title: string; body: string; empty: boolean } | null>(null);
  const [push, setPush] = useState<PushInfo | null>(null);
  const [thisDevice, setThisDevice] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    const [n, p, d, dg, pu] = await Promise.all([
      api<{ items: AppNotification[]; unread: number }>(apiUrl, "/v1/notifications"),
      api<NotificationPreferences>(apiUrl, "/v1/notifications/preferences"),
      api<{ items: EmailDelivery[] }>(apiUrl, "/v1/notifications/deliveries"),
      api<DigestSettings>(apiUrl, "/v1/digest"),
      api<PushInfo>(apiUrl, "/v1/notifications/push"),
    ]);
    setPush(pu);
    try {
      const sub = pushSupported() ? await currentSubscription() : null;
      setThisDevice(sub ? await endpointFingerprint(sub.endpoint) : null);
    } catch {
      setThisDevice(null);
    }
    setDigest(dg);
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
  const enablePush = () =>
    run(async () => {
      if (!push?.enabled) return;
      const body = await subscribeThisBrowser(push.publicKey);
      await api(apiUrl, "/v1/notifications/push/subscriptions", { method: "POST", json: body });
    }, t("Push is on for this device. Choose below what you want to get as push.", "Push ist auf diesem Gerät eingeschaltet. Wähle unten, wofür du Push bekommen willst."));
  const disablePush = (id?: string) =>
    run(async () => {
      if (!push?.enabled) return;
      const mine = push.subscriptions.find((s) => s.fingerprint === thisDevice);
      const target = id ?? mine?.id;
      if (target) await api(apiUrl, `/v1/notifications/push/subscriptions/${encodeURIComponent(target)}`, { method: "DELETE" });
      if (!id || id === mine?.id) await (await currentSubscription())?.unsubscribe();
    });
  const testPush = () =>
    run(async () => {
      const r = await api<{ devices: number; sent: number }>(apiUrl, "/v1/notifications/push/test", { method: "POST" });
      if (r.sent === 0) throw new Error(t("The push service did not accept the test message. Try again in a moment.", "Der Push-Dienst hat die Testnachricht nicht angenommen. Versuche es gleich noch einmal."));
    }, t("Test message sent. It should appear in a moment.", "Testnachricht abgeschickt. Sie sollte gleich erscheinen."));
  const toggle = (category: string, channel: "app" | "email" | "push", enabled: boolean) =>
    run(() => api(apiUrl, "/v1/notifications/preferences", { method: "PATCH", json: { category, channel, enabled } }));
  const saveDigest = (next: Partial<DigestSettings>) => {
    if (!digest) return;
    const merged = { ...digest, ...next };
    if (merged.weekdays.length === 0) return setNotice({ ok: false, text: t("Choose at least one weekday.", "Wähle mindestens einen Wochentag.") });
    setPreview(null);
    void run(() => api(apiUrl, "/v1/digest", { method: "PUT", json: { enabled: merged.enabled, time: merged.time, timezone: merged.timezone, weekdays: merged.weekdays } }));
  };
  const showPreview = () => run(async () => setPreview(await api(apiUrl, "/v1/digest/preview")));
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const testMail = () =>
    run(async () => {
      const r = await api<{ sent: boolean }>(apiUrl, "/v1/notifications/test-email", { method: "POST" });
      if (!r.sent) throw new Error(t("E-mails are only logged (MAIL_DRIVER=log), not sent.", "E-Mails werden nur protokolliert (MAIL_DRIVER=log), nicht versendet."));
    }, t("Test e-mail sent. Check your inbox.", "Testmail gesendet. Sieh in deinem Postfach nach."));

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1 style={{ margin: 0 }}>{t("Notifications", t("Notifications", "Benachrichtigungen"))}</h1>
        <button type="button" className="btn" disabled={unread === 0} onClick={() => void markRead()}>{t("Mark all read", t("Mark all read", "Alle gelesen"))}</button>
      </div>
      {notice && <div className={notice.ok ? "chip ok" : "error"} role={notice.ok ? "status" : "alert"}>{notice.text}</div>}

      <section className="card" aria-label={t("Inbox", t("Inbox", "Posteingang"))}>
        {items?.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>{t("Nothing new. What GitHub and Quarterdeck tell you appears here.", t("Nothing new. What GitHub and Quarterdeck tell you appears here.", "Nichts Neues. Hier erscheint, was GitHub und Quarterdeck dir melden."))}</p>}
        {items?.map((n) => {
          const href = n.link ? safeHref(n.link) : undefined;
          return (
            <div key={n.id} style={{ padding: "12px 16px", borderTop: "1px solid var(--line)", opacity: n.readAt ? 0.65 : 1 }} className="stack">
              <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                <div style={{ overflowWrap: "anywhere", minWidth: 0, flex: 1 }}>
                  <strong>{n.title}</strong>
                  <div className="small muted" style={{ whiteSpace: "pre-line" }}>{n.body}</div>
                </div>
                {!n.readAt && <button type="button" className="btn" onClick={() => void markRead([n.id])}>{t("Read", t("Read", "Gelesen"))}</button>}
              </div>
              <div className="row small muted" style={{ gap: 8 }}>
                <span>{formatTimestamp(n.createdAt)}</span>
                {href && <a href={href} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>{t("Open", t("Open", "Öffnen"))}</a>}
              </div>
            </div>
          );
        })}
      </section>

      {digest && (
        <section className="card" style={{ padding: 16 }} aria-label={t("Daily digest", t("Daily digest", "Tagesüberblick"))} id="digest">
          <h2 style={{ marginTop: 0 }}>{t("Daily digest", t("Daily digest", "Tagesüberblick"))}</h2>
          <p className="muted small">{t("A summary once a day: overdue tasks and tasks due today, issues and pull requests assigned to you, open pull requests of others. With nothing to report, nothing is sent. Below under “Where to?” you choose whether it goes to the app, by e-mail or both.", t("A summary once a day: overdue tasks and tasks due today, issues and pull requests assigned to you, open pull requests of others. With nothing to report, nothing is sent. Below under “Where to?” you choose whether it goes to the app, by e-mail or both.", "Einmal am Tag eine Zusammenfassung: überfällige und heute fällige Aufgaben, dir zugewiesene Issues und Pull Requests, offene Pull Requests anderer. Ist nichts zu melden, kommt auch nichts. Ob sie in die App, per E-Mail oder in beides geht, stellst du unten bei „Wohin?“ ein."))}</p>
          {digest.scheduler === "off" && <p className="error" role="alert">{t("Nothing triggers the daily digest on this server. Set", "Auf diesem Server löst nichts den Tagesüberblick aus. Setze")} <code>SCHEDULER=internal</code> {t("or set up a cron job with", "oder richte einen Cron mit")} <code>CRON_SECRET</code>{t(".", " ein.")}</p>}
          <div className="stack">
            <label className="row" style={{ minHeight: 44, gap: 8 }}>
              <input type="checkbox" checked={digest.enabled} onChange={(e) => saveDigest({ enabled: e.target.checked })} />
              {t("Send the daily digest", "Tagesüberblick schicken")}
            </label>
            {digest.enabled && (
              <>
                <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>
                  <label className="stack" style={{ gap: 4 }}>
                    <span className="small muted">{t("Time", t("Time", "Uhrzeit"))}</span>
                    <input type="time" value={digest.time} onChange={(e) => e.target.value && saveDigest({ time: e.target.value })} style={{ minHeight: 44 }} />
                  </label>
                  <label className="stack" style={{ gap: 4, flex: 1, minWidth: 180 }}>
                    <span className="small muted">{t("Time zone", t("Time zone", "Zeitzone"))}</span>
                    <input value={digest.timezone} list="zones" onChange={(e) => setDigest({ ...digest, timezone: e.target.value })} onBlur={(e) => saveDigest({ timezone: e.target.value })} style={{ minHeight: 44 }} />
                    <datalist id="zones">{["Europe/Berlin", "Europe/Vienna", "Europe/Zurich", "Europe/London", "America/New_York", "America/Los_Angeles", "UTC", browserZone].map((z) => <option key={z} value={z} />)}</datalist>
                  </label>
                </div>
                {digest.timezone !== browserZone && <button type="button" className="btn" onClick={() => saveDigest({ timezone: browserZone })}>{t("Use this device’s time zone", "Zeitzone dieses Geräts nehmen")} ({browserZone})</button>}
                <div className="row" style={{ flexWrap: "wrap", gap: 4 }} role="group" aria-label={t("Weekdays", t("Weekdays", "Wochentage"))}>
                  {WEEKDAY_LABELS.map((label, i) => {
                    const day = i + 1;
                    const on = digest.weekdays.includes(day);
                    return (
                      <button key={day} type="button" className={on ? "btn pri" : "btn"} aria-pressed={on} style={{ minWidth: 44, minHeight: 44 }} onClick={() => saveDigest({ weekdays: on ? digest.weekdays.filter((d) => d !== day) : [...digest.weekdays, day].sort() })}>
                        {label}
                      </button>
                    );
                  })}
                </div>
                <p className="muted small" style={{ margin: 0 }}>{t(`It arrives at the set time, at the latest ${Math.round(digest.catchUpMinutes / 60)} hours later if the server was briefly unreachable. After that it is skipped for that day.`, `Er kommt zur eingestellten Uhrzeit, spätestens ${Math.round(digest.catchUpMinutes / 60)} Stunden danach, falls der Server kurz nicht erreichbar war. Danach entfällt er für diesen Tag.`)}</p>
              </>
            )}
            <div className="row">
              <button type="button" className="btn" onClick={() => void showPreview()}>{t("Preview", t("Preview", "Vorschau"))}</button>
            </div>
            {preview && (preview.empty ? <p className="muted small" style={{ margin: 0 }}>{t("Right now there would be nothing to report.", t("Right now there would be nothing to report.", "Im Moment gäbe es nichts zu melden."))}</p> : (
              <div className="card" style={{ padding: 12 }}>
                <strong>{preview.title}</strong>
                <div className="small muted" style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{preview.body}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {prefs && (
        <section className="card" style={{ padding: 16 }} aria-label={t("Settings", t("Settings", "Einstellungen"))}>
          <h2 style={{ marginTop: 0 }}>{t("Where to?", t("Where to?", "Wohin?"))}</h2>
          {!prefs.mailSends && <p className="muted small">{t("E-mails are not sent yet:", "E-Mails werden noch nicht versendet:")} <code>MAIL_DRIVER</code> {t("is set to", "steht auf")} <code>log</code>. {t("Enter SMTP, Resend or Postmark in the instance’s configuration.", "Trage SMTP, Resend oder Postmark in der Konfiguration der Instanz ein.")}</p>}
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
                      {t("In the app", "In der App")}
                    </label>
                    <label className="row" style={{ minHeight: 44, gap: 8 }}>
                      <input type="checkbox" checked={c.email} onChange={(e) => void toggle(c.category, "email", e.target.checked)} />
                      {t("By e-mail", "Per E-Mail")}
                    </label>
                    {prefs.push.enabled && (
                      <label className="row" style={{ minHeight: 44, gap: 8 }}>
                        <input type="checkbox" checked={c.push} onChange={(e) => void toggle(c.category, "push", e.target.checked)} />
                        {t("As push", "Als Push")}
                      </label>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button type="button" className="btn" onClick={() => void testMail()}>{t("Send me a test e-mail", t("Send me a test e-mail", "Testmail an mich"))}</button>
          </div>
        </section>
      )}

      {push && (
        <section className="card" style={{ padding: 16 }} aria-label="Push" id="push">
          <h2 style={{ marginTop: 0 }}>{t("Push on your devices", t("Push on your devices", "Push auf deinen Geräten"))}</h2>
          {!push.enabled && <p className="muted small" style={{ margin: 0 }}>{t("Push is off on this instance. Whoever runs it turns it on with", "Push ist auf dieser Instanz ausgeschaltet. Wer sie betreibt, schaltet es mit")} <code>WEB_PUSH=on</code> {t("and the VAPID keys", "und den VAPID-Schlüsseln ein")} (<code>qd setup</code> {t("creates them).", "erzeugt sie).")}</p>}
          {push.enabled && (
            <div className="stack">
              <p className="muted small" style={{ margin: 0 }}>{t("The browser shows messages even when Quarterdeck is not open. Under “Where to?” you choose what you get. The content is sent encrypted through your browser’s push service.", t("The browser shows messages even when Quarterdeck is not open. Under “Where to?” you choose what you get. The content is sent encrypted through your browser’s push service.", "Der Browser zeigt Meldungen auch dann, wenn Quarterdeck nicht offen ist. Was du bekommst, stellst du bei „Wohin?“ ein. Der Inhalt wird verschlüsselt über den Push-Dienst deines Browsers geschickt."))}</p>
              {!pushSupported() && <p className="error" role="alert">{t("This browser cannot do push. On iPhone and iPad it works only after you add Quarterdeck to the home screen.", t("This browser cannot do push. On iPhone and iPad it works only after you add Quarterdeck to the home screen.", "Dieser Browser kann kein Push. Auf iPhone und iPad geht es erst, wenn du Quarterdeck zum Home-Bildschirm hinzugefügt hast."))}</p>}
              {pushSupported() && typeof Notification !== "undefined" && Notification.permission === "denied" && <p className="error" role="alert">{t("The browser blocks notifications for this page. Allow them in the site settings.", t("The browser blocks notifications for this page. Allow them in the site settings.", "Der Browser blockiert Benachrichtigungen für diese Seite. Erlaube sie in den Seiteneinstellungen."))}</p>}
              {pushSupported() && (
                <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                  {thisDevice && push.subscriptions.some((s) => s.fingerprint === thisDevice) ? (
                    <>
                      <button type="button" className="btn" onClick={() => void disablePush()}>{t("Turn off on this device", t("Turn off on this device", "Auf diesem Gerät ausschalten"))}</button>
                      <button type="button" className="btn" onClick={() => void testPush()}>{t("Test message", t("Test message", "Testnachricht"))}</button>
                    </>
                  ) : (
                    <button type="button" className="btn pri" onClick={() => void enablePush()}>{t("Turn on on this device", t("Turn on on this device", "Auf diesem Gerät einschalten"))}</button>
                  )}
                </div>
              )}
              {push.subscriptions.length > 0 && (
                <div className="stack" aria-label={t("Devices", t("Devices", "Geräte"))}>
                  {push.subscriptions.map((s) => (
                    <div key={s.id} className="row" style={{ justifyContent: "space-between", borderTop: "1px solid var(--line)", paddingTop: 8, gap: 8 }}>
                      <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                        {s.userAgent ?? deviceLabel("")}
                        {s.fingerprint === thisDevice && <span className="chip" style={{ marginLeft: 8 }}>{t("this device", t("this device", "dieses Gerät"))}</span>}
                        <div className="small muted">{t("since", "seit")} {formatTimestamp(s.createdAt)}{s.failures > 0 ? t(` · ${s.failures} failed attempts`, ` · ${s.failures} Fehlversuche`) : ""}</div>
                      </div>
                      <button type="button" className="btn" onClick={() => void disablePush(s.id)}>{t("Remove", t("Remove", "Entfernen"))}</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {deliveries.length > 0 && (
        <details className="card" style={{ padding: 16 }}>
          <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>{t("Delivery log", t("Delivery log", "Versandprotokoll"))}</summary>
          <div className="stack" style={{ marginTop: 8 }}>
            {deliveries.map((d) => (
              <div key={d.id} className="small" style={{ overflowWrap: "anywhere" }}>
                <span className={d.status === "sent" ? "chip ok" : d.status === "failed" ? "chip warn" : "chip"}>{d.status === "sent" ? t("sent", "gesendet") : d.status === "failed" ? t("failed", "fehlgeschlagen") : t("not sent", "nicht gesendet")}</span>{" "}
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
