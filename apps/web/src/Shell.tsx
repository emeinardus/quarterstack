// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react";
import type { User } from "./api";
import { t } from "./i18n";

const NAV = [
  { href: "/", label: t("Today", "Heute"), icon: "M4 11 12 4l8 7v9h-5v-6H9v6H4z" },
  { href: "/projects", label: t("Projects", "Projekte"), icon: "M3 7h7l2 2h9v10H3z" },
  { href: "/knowledge", label: t("Knowledge", "Wissen"), icon: "M6 6h.01M18 6h.01M12 18h.01M6 6l6 12M18 6l-6 12" },
  { href: "/more", label: t("More", "Mehr"), icon: "M4 7h16M4 12h16M4 17h16" },
];

function Icon({ d }: { d: string }) {
  return <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
}

/** Mobile-first shell: bottom tab bar on phones, sidebar from 1024px. */
export function Shell({ children, user, onLogout, unread = 0 }: { children: ReactNode; user: User; onLogout: () => void; unread?: number }) {
  const path = location.pathname;
  const current = (href: string) => (href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined;
  return (
    <div className="shell">
      <nav className="sidebar" aria-label={t("Main navigation", "Hauptnavigation")}>
        <div className="brand"><span className="logo">q/</span>Quarterdeck</div>
        {NAV.map((n) => <a key={n.href} href={n.href} aria-current={current(n.href)}><Icon d={n.icon} />{n.label}{n.href === "/more" && unread > 0 && <span className="dot" role="img" aria-label={t(`${unread} unread notifications`, `${unread} ungelesene Benachrichtigungen`)} />}</a>)}
        <div style={{ marginTop: "auto" }} className="stack">
          <div className="small muted">{user.name} · {user.email}</div>
          <button type="button" className="btn" onClick={onLogout}>{t("Sign out", "Abmelden")}</button>
        </div>
      </nav>
      <main>{children}</main>
      <nav className="tabbar" aria-label={t("Main navigation", "Hauptnavigation")}>
        {NAV.slice(0, 2).map((n) => <a key={n.href} href={n.href} aria-current={current(n.href)}><Icon d={n.icon} />{n.label}{n.href === "/more" && unread > 0 && <span className="dot" role="img" aria-label={t(`${unread} unread notifications`, `${unread} ungelesene Benachrichtigungen`)} />}</a>)}
        <a className="add" href="/capture" aria-label={t("Capture", "Erfassen")}>+</a>
        {NAV.slice(2).map((n) => <a key={n.href} href={n.href} aria-current={current(n.href)}><Icon d={n.icon} />{n.label}{n.href === "/more" && unread > 0 && <span className="dot" role="img" aria-label={t(`${unread} unread notifications`, `${unread} ungelesene Benachrichtigungen`)} />}</a>)}
      </nav>
    </div>
  );
}
