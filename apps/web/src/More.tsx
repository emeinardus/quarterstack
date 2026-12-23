// SPDX-License-Identifier: AGPL-3.0-only
import type { User } from "./api";
import { t } from "./i18n";
import { LanguageSwitch } from "./LanguageSwitch";

/** Everything that does not have a tab of its own. */
export function More({ apiUrl, user, onLogout }: { apiUrl: string; user: User; onLogout: () => void }) {
  const items = [
    { href: "/tasks", title: t("Tasks", "Aufgaben"), text: t("All open and finished tasks", "Alle offenen und erledigten Aufgaben") },
    { href: "/standup", title: "Standup", text: t("What you did, ready to paste", "Was du gemacht hast, zum Einfügen") },
    { href: "/snippets", title: "Snippets", text: t("Commands and texts to use again", "Befehle und Texte zum Wiederverwenden") },
    { href: "/account", title: t("Account", "Konto"), text: t("Name, time zone, password, signed-in devices, export your data", "Name, Zeitzone, Passwort, angemeldete Geräte, Daten exportieren") },
    { href: "/notifications", title: t("Notifications", "Benachrichtigungen"), text: t("Inbox, e-mail rules and delivery log", "Posteingang, E-Mail-Regeln und Versandprotokoll") },
    { href: "/reviews", title: "Reviews", text: t("Let Claude check pull requests and post the review to GitHub if you want", "Pull Requests von Claude prüfen lassen und die Review auf Wunsch in GitHub posten") },
    { href: "/releases", title: "Releases", text: t("Suggest a version, generate notes, save as draft or publish", "Version vorschlagen, Notes erzeugen, als Entwurf speichern oder veröffentlichen") },
    { href: "/cloud", title: t("Cloud usage", "Cloud-Verbrauch"), text: t("Quotas of your cloud accounts, warnings at 80 % and 95 %", "Kontingente deiner Cloud-Konten, Warnung bei 80 % und 95 %") },
    { href: "/skills", title: "Skills", text: t("Skills in Claude format: edit, version, import, export", "Skills im Claude-Format: bearbeiten, versionieren, importieren, exportieren") },
    { href: "/tokens", title: t("Access tokens", "Zugriffstoken"), text: t("Create and revoke tokens for the command line (qs)", "Tokens für die Kommandozeile (qs) anlegen und widerrufen") },
    { href: "/settings", title: t("Settings", "Einstellungen"), text: t("Change credentials, switches and providers of this instance (admins only)", "Zugänge, Schalter und Anbieter dieser Instanz ändern (nur Admins)") },
    { href: "/github/activity", title: "Code", text: t("Pull requests and issues of your repositories", "Pull Requests und Issues deiner Repositories") },
    { href: "/github", title: "GitHub", text: t("Connect accounts, choose repositories, link them to projects", "Konten verbinden, Repositories wählen, Projekten zuordnen") },
  ];
  return (
    <div className="stack">
      <h1>{t("More", "Mehr")}</h1>
      <div className="card">
        {items.map((i) => (
          <a key={i.href} href={i.href} style={{ display: "block", padding: "14px 16px", borderTop: "1px solid var(--line)" }}>
            <div>{i.title}</div>
            <div className="small muted">{i.text}</div>
          </a>
        ))}
      </div>
      <LanguageSwitch apiUrl={apiUrl} />
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="small muted" style={{ overflowWrap: "anywhere" }}>{user.name} · {user.email}</span>
        <button type="button" className="btn" onClick={onLogout}>{t("Sign out", "Abmelden")}</button>
      </div>
    </div>
  );
}
