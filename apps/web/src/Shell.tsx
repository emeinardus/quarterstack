// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState, type ReactNode } from "react";
import type { User } from "./api";
import { CommandPalette } from "./CommandPalette";
import { t } from "./i18n";

const icons = {
  today: "M4 11 12 4l8 7v9h-5v-6H9v6H4z",
  tasks: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  projects: "M3 7h7l2 2h9v10H3z",
  github: "M7 5v14M17 9v2a4 4 0 0 1-4 4H7M17 5v.01",
  knowledge: "M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5c-3.5-.5-6.5 0-8.5 1.5zM12 6.5v13",
  skills: "M12 4l2.2 5.8L20 12l-5.8 2.2L12 20l-2.2-5.8L4 12l5.8-2.2z",
  reviews: "M4 12s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6zM12 12h.01",
  releases: "M4 12V4h8l8 8-8 8zM8 8h.01",
  cloud: "M7 18a4 4 0 0 1 0-8 5 5 0 0 1 9.5-1A4.5 4.5 0 0 1 17 18z",
  bell: "M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4",
  settings: "M4 8h10M18 8h2M4 16h2M10 16h10M16 6v4M8 14v4",
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0",
  snippets: "M8 7l-5 5 5 5M16 7l5 5-5 5",
  standup: "M4 5h16v11h-9l-5 4v-4H4zM8 9h8M8 12h5",
  out: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",
  more: "M4 7h16M4 12h16M4 17h16",
};

const TODAY = { href: "/", label: t("Today", "Heute"), icon: icons.today };
const PROJECTS = { href: "/projects", label: t("Projects", "Projekte"), icon: icons.projects };
const KNOWLEDGE = { href: "/knowledge", label: t("Knowledge", "Wissen"), icon: icons.knowledge };
const MORE = { href: "/more", label: t("More", "Mehr"), icon: icons.more };

/** Everything has its own entry where there is room for it; phones get the rest under "More". */
export const SIDEBAR = [
  TODAY,
  { href: "/tasks", label: t("Tasks", "Aufgaben"), icon: icons.tasks },
  PROJECTS,
  { href: "/github", label: "GitHub", icon: icons.github },
  KNOWLEDGE,
  { href: "/skills", label: "Skills", icon: icons.skills },
  { href: "/snippets", label: "Snippets", icon: icons.snippets },
  { href: "/standup", label: "Standup", icon: icons.standup },
  { href: "/reviews", label: "Reviews", icon: icons.reviews },
  { href: "/releases", label: "Releases", icon: icons.releases },
  { href: "/cloud", label: t("Cloud usage", "Cloud-Verbrauch"), icon: icons.cloud },
  { href: "/notifications", label: t("Notifications", "Benachrichtigungen"), icon: icons.bell },
  { href: "/settings", label: t("Settings", "Einstellungen"), icon: icons.settings },
  { href: "/account", label: t("Account", "Konto"), icon: icons.account },
  { ...MORE, label: t("More", "Mehr") },
];

const COLLAPSE_KEY = "qs.sidebar";

function Icon({ d }: { d: string }) {
  return <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
}

/** Bottom tabs on phones, a collapsible sidebar from 768px (folded until 1023px), ⌘K everywhere. */
export function Shell({ children, apiUrl, user, onLogout, unread = 0 }: { children: ReactNode; apiUrl: string; user: User; onLogout: () => void; unread?: number }) {
  const path = location.pathname;
  const current = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`)) ? "page" : undefined;
  const [palette, setPalette] = useState(false);
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "open";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  function toggle() {
    setOpen(!open);
    try {
      localStorage.setItem(COLLAPSE_KEY, open ? "" : "open");
    } catch {
      // storage blocked: the choice lasts until the next page
    }
  }

  const link = (n: { href: string; label: string; icon: string }, dotted: string) => (
    <a key={n.href} href={n.href} aria-current={current(n.href)} title={n.label}>
      <Icon d={n.icon} />
      <span className="label">{n.label}</span>
      {n.href === dotted && unread > 0 && <span className="dot" role="img" aria-label={t(`${unread} unread notifications`, `${unread} ungelesene Benachrichtigungen`)} />}
    </a>
  );

  return (
    <div className="shell">
      <nav className={open ? "sidebar open" : "sidebar"} aria-label={t("Main navigation", "Hauptnavigation")}>
        <div className="brand"><span className="logo">q/</span><span className="label">Quarterstack</span></div>
        <button type="button" className="btn fold" aria-expanded={open} aria-label={t("Expand or fold the sidebar", "Seitenleiste auf- oder zuklappen")} onClick={toggle}>{open ? "«" : "»"}</button>
        <button type="button" className="btn search" aria-label={t("Search and commands", "Suchen und Befehle")} onClick={() => setPalette(true)}>
          <Icon d="M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM16 16l4.5 4.5" />
          <span className="label">{t("Search or jump to", "Suchen oder springen")}</span>
          <span className="label mono muted">⌘K</span>
        </button>
        {SIDEBAR.map((n) => link(n, "/notifications"))}
        <div className="stack foot">
          <div className="small muted label">{user.name} · {user.email}</div>
          <button type="button" className="btn out" title={t("Sign out", "Abmelden")} aria-label={t("Sign out", "Abmelden")} onClick={onLogout}><Icon d={icons.out} /><span className="label">{t("Sign out", "Abmelden")}</span></button>
        </div>
      </nav>
      <main>{children}</main>
      <nav className="tabbar" aria-label={t("Main navigation", "Hauptnavigation")}>
        {[TODAY, PROJECTS].map((n) => link(n, "/more"))}
        <a className="add" href="/capture" aria-label={t("Capture", "Erfassen")}>+</a>
        {[KNOWLEDGE, MORE].map((n) => link(n, "/more"))}
      </nav>
      <CommandPalette apiUrl={apiUrl} open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}
