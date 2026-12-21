// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react";
import { NEUTRAL, type Branding } from "./branding";

const NAV = [
  { href: "/", label: "Heute", icon: "M4 11 12 4l8 7v9h-5v-6H9v6H4z" },
  { href: "/projects", label: "Projekte", icon: "M3 7h7l2 2h9v10H3z" },
  { href: "/knowledge", label: "Wissen", icon: "M6 6h.01M18 6h.01M12 18h.01M6 6l6 12M18 6l-6 12" },
  { href: "/more", label: "Mehr", icon: "M4 7h16M4 12h16M4 17h16" },
];

function Icon({ d }: { d: string }) {
  return <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
}

/** Mobile-first shell: bottom tab bar on phones, sidebar from 1024px. */
export function Shell({ children, branding = NEUTRAL }: { children: ReactNode; branding?: Branding }) {
  const path = location.pathname;
  const current = (href: string) => (href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined;
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Hauptnavigation">
        <div className="brand">{branding.logoUrl ? <img className="logo" src={branding.logoUrl} alt="" /> : <span className="logo">{branding.monogram}</span>}{branding.displayName}</div>
        {NAV.map((n) => <a key={n.href} href={n.href} aria-current={current(n.href)}><Icon d={n.icon} />{n.label}</a>)}
      </nav>
      <main>{children}</main>
      <nav className="tabbar" aria-label="Hauptnavigation">
        {NAV.slice(0, 2).map((n) => <a key={n.href} href={n.href} aria-current={current(n.href)}><Icon d={n.icon} />{n.label}</a>)}
        <a className="add" href="/capture" aria-label="Erfassen">+</a>
        {NAV.slice(2).map((n) => <a key={n.href} href={n.href} aria-current={current(n.href)}><Icon d={n.icon} />{n.label}</a>)}
      </nav>
    </div>
  );
}
