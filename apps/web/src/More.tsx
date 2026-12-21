// SPDX-License-Identifier: AGPL-3.0-only

/** Everything that does not have a tab of its own. */
export function More() {
  const items = [
    { href: "/notifications", title: "Benachrichtigungen", text: "Posteingang, E-Mail-Regeln und Versandprotokoll" },
    { href: "/reviews", title: "Reviews", text: "Pull Requests von Claude prüfen lassen und die Review auf Wunsch in GitHub posten" },
    { href: "/releases", title: "Releases", text: "Version vorschlagen, Notes erzeugen, als Entwurf speichern oder veröffentlichen" },
    { href: "/cloud", title: "Cloud-Verbrauch", text: "Kontingente deiner Cloud-Konten, Warnung bei 80 % und 95 %" },
    { href: "/skills", title: "Skills", text: "Skills im Claude-Format: bearbeiten, versionieren, importieren, exportieren" },
    { href: "/tokens", title: "Zugriffstoken", text: "Tokens für die Kommandozeile (qd) anlegen und widerrufen" },
    { href: "/settings", title: "Einstellungen", text: "Zugänge, Schalter und Anbieter dieser Instanz ändern (nur Admins)" },
    { href: "/github/activity", title: "Code", text: "Pull Requests und Issues deiner Repositories" },
    { href: "/github", title: "GitHub", text: "Konten verbinden, Repositories wählen, Projekten zuordnen" },
  ];
  return (
    <div className="stack">
      <h1>Mehr</h1>
      <div className="card">
        {items.map((i) => (
          <a key={i.href} href={i.href} style={{ display: "block", padding: "14px 16px", borderTop: "1px solid var(--line)" }}>
            <div>{i.title}</div>
            <div className="small muted">{i.text}</div>
          </a>
        ))}
      </div>
    </div>
  );
}
