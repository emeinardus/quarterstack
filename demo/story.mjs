// SPDX-License-Identifier: AGPL-3.0-only
// The invented working life the demo shows. Every text has an English and a German version: [en, de].
// Days are relative to today: -2 is the day before yesterday.

export const person = { name: "Robin Vega", email: "robin@example.org", login: "robin-vega" };

export const areas = [
  { key: "shop", name: ["Harborline (client)", "Harborline (Kunde)"] },
  { key: "club", name: ["Rowing club", "Ruderverein"] },
  { key: "own", name: ["Own projects", "Eigene Projekte"] },
];

export const projects = [
  { key: "store", area: "shop", name: "Harborline Shop", status: "active", description: ["Online shop for a chandler, with stock from two warehouses.", "Onlineshop für einen Schiffsausrüster, mit Beständen aus zwei Lagern."], target: 40 },
  { key: "stock", area: "shop", name: ["Stock service", "Lagerdienst"], status: "active", description: ["Keeps stock in step between shop and warehouses.", "Hält die Bestände zwischen Shop und Lagern gleich."], target: 24 },
  { key: "booking", area: "club", name: ["Boat booking", "Bootsbuchung"], status: "active", description: ["Members reserve boats on their phones.", "Mitglieder reservieren Boote am Handy."], target: 75 },
  { key: "tide", area: "own", name: "tide-cli", status: "active", description: ["Tide tables in the terminal.", "Gezeitentabellen im Terminal."] },
  { key: "blog", area: "own", name: "Blog", status: "paused", description: ["Notes on small tools.", "Notizen über kleine Werkzeuge."] },
];

export const repositories = [
  { name: "harborline/shop", project: "store", description: "Online shop", release: "v2.8.1", releasedDaysAgo: 9 },
  { name: "harborline/stock-service", project: "stock", description: "Stock service", release: "v1.4.0", releasedDaysAgo: 21 },
  { name: "rowing-club-nord/booking", project: "booking", description: "Boat booking", release: "v0.9.2", releasedDaysAgo: 34 },
  { name: "robin-vega/tide-cli", project: "tide", description: "Tide tables in the terminal", release: "v3.1.0", releasedDaysAgo: 48, private: false },
];

/** [repository, number, title, author, state, day it changed, more] */
export const pulls = [
  ["harborline/shop", 412, "feat(checkout): pay by invoice", "lena-k", "open", 0, { asks: true, branch: "invoice", labels: ["checkout"] }],
  ["harborline/stock-service", 88, "fix: count reserved items only once", "samir-o", "open", -1, { asks: true, branch: "reserved-once", labels: ["bug"] }],
  ["harborline/shop", 409, "feat(search): forgive typing mistakes", "robin-vega", "open", 0, { branch: "fuzzy-search" }],
  ["rowing-club-nord/booking", 57, "feat: remind people an hour before", "robin-vega", "open", -2, { draft: true, branch: "reminder" }],
  ["harborline/shop", 407, "fix(cart): keep the voucher after signing in", "robin-vega", "merged", -1, { branch: "voucher" }],
  ["harborline/shop", 405, "chore: update dependencies", "lena-k", "merged", -3, { branch: "deps" }],
  ["harborline/stock-service", 86, "feat: tell the shop when stock runs low", "robin-vega", "merged", -4, { branch: "low-stock" }],
  ["robin-vega/tide-cli", 31, "feat: show moon phases", "noor-d", "merged", -6, { branch: "moon" }],
];

export const issues = [
  ["harborline/shop", 411, "Shipping costs are missing for islands", "lena-k", "open", 0, { mine: true, labels: ["bug"] }],
  ["harborline/shop", 398, "Offer pick-up in the store", "lena-k", "open", -5, { labels: ["idea"] }],
  ["rowing-club-nord/booking", 55, "Boats in repair can still be booked", "jo-maas", "open", -1, { mine: true, labels: ["bug"] }],
  ["robin-vega/tide-cli", 30, "Wrong time zone for the Azores", "noor-d", "open", -8, { labels: ["bug"] }],
  ["harborline/stock-service", 84, "Slow import on Mondays", "samir-o", "closed", -4, {}],
];

/** Own commits, for the standup and for the suggested versions: [repository, message, day, hour] */
export const commits = [
  ["harborline/shop", "feat(search): rank exact matches first", 0, 9],
  ["harborline/shop", "test(search): umlauts and double letters", 0, 10],
  ["harborline/shop", "fix(cart): keep the voucher after signing in", -1, 11],
  ["harborline/shop", "feat(search): forgive typing mistakes", -1, 15],
  ["rowing-club-nord/booking", "feat: remind people an hour before", -2, 19],
  ["rowing-club-nord/booking", "fix: start of the season is configurable", -2, 20],
  ["harborline/stock-service", "feat: tell the shop when stock runs low", -4, 14],
  ["harborline/stock-service", "refactor: one place for warehouse names", -5, 10],
  ["harborline/shop", "docs: how a release is made", -5, 16],
  ["robin-vega/tide-cli", "fix: round heights to centimetres", -7, 21],
];

/** [project, title, status, priority, due day or null, description] */
export const tasks = [
  ["store", ["Add shipping costs for islands", "Versandkosten für Inseln ergänzen"], "in_progress", "high", 0, ["Zones 7 and 8 are missing in the table. Lena has the prices.", "In der Tabelle fehlen die Zonen 7 und 8. Lena hat die Preise."]],
  ["store", ["Try invoice payment in the test shop", "Rechnungskauf im Testshop ausprobieren"], "open", "medium", 0],
  ["booking", ["Block boats that are in repair", "Boote in Reparatur sperren"], "open", "high", -1],
  ["stock", ["Agree on the Monday import with Samir", "Montagsimport mit Samir abstimmen"], "open", "medium", 1],
  ["store", ["Release 2.9.0", "Version 2.9.0 veröffentlichen"], "open", "medium", 2],
  ["booking", ["Collect wishes at the club evening", "Wünsche beim Vereinsabend sammeln"], "open", "low", 5],
  ["tide", ["Correct the time zone of the Azores", "Zeitzone der Azoren korrigieren"], "open", "low", null],
  ["stock", ["Switch the alarm for low stock on", "Warnung bei knappem Bestand einschalten"], "open", "medium", 3],
  ["store", ["Voucher disappears after signing in", "Gutschein verschwindet nach der Anmeldung"], "done", "high", -1],
  ["stock", ["Find out why the import is slow", "Herausfinden, warum der Import langsam ist"], "done", "medium", -4],
];

export const notes = [
  {
    title: ["Release checklist", "Release-Checkliste"],
    project: "store",
    body: [
      "Before every release of the shop. #release\n\n- [x] Changelog read by somebody else\n- [x] Backup from last night is there\n- [ ] Invoice payment tried in the test shop\n- [ ] Support knows what changes\n\nPrices for the islands: [[Shipping zones]]",
      "Vor jeder Version des Shops. #release\n\n- [x] Changelog von jemand anderem gelesen\n- [x] Sicherung von letzter Nacht ist da\n- [ ] Rechnungskauf im Testshop probiert\n- [ ] Support weiß, was sich ändert\n\nPreise für die Inseln: [[Versandzonen]]",
    ],
  },
  {
    title: ["Shipping zones", "Versandzonen"],
    project: "store",
    body: [
      "From the call with Lena. #harborline\n\n| Zone | Where | Up to 5 kg |\n| --- | --- | --- |\n| 6 | Mainland | 5.90 |\n| 7 | Islands with a bridge | 7.90 |\n| 8 | Islands with a ferry | 12.50 |\n\n> Heavy anchors go by freight, never by parcel.\n\nBelongs to the [[Release checklist]].",
      "Aus dem Telefonat mit Lena. #harborline\n\n| Zone | Wo | Bis 5 kg |\n| --- | --- | --- |\n| 6 | Festland | 5,90 |\n| 7 | Inseln mit Brücke | 7,90 |\n| 8 | Inseln mit Fähre | 12,50 |\n\n> Schwere Anker gehen per Spedition, nie als Paket.\n\nGehört zur [[Release-Checkliste]].",
    ],
  },
  {
    title: ["Why the import was slow", "Warum der Import langsam war"],
    project: "stock",
    body: [
      "One query per article, 40,000 articles. #performance\n\n```sql\nselect article_id, sum(amount)\nfrom stock_moves\ngroup by article_id;\n```\n\nOne query for all of them: **11 minutes became 9 seconds**.",
      "Eine Abfrage pro Artikel, 40.000 Artikel. #performance\n\n```sql\nselect article_id, sum(amount)\nfrom stock_moves\ngroup by article_id;\n```\n\nEine Abfrage für alle: **Aus 11 Minuten wurden 9 Sekunden**.",
    ],
  },
  {
    title: ["Ideas for tide-cli", "Ideen für tide-cli"],
    project: "tide",
    body: ["- Moon phases (done)\n- A warning for spring tides\n- Output as calendar file\n\n#ideas", "- Mondphasen (fertig)\n- Warnung bei Springflut\n- Ausgabe als Kalenderdatei\n\n#ideen"],
  },
];

export const today = ["Morning: search, then the island prices.\n\nCall Samir about [[Why the import was slow]].", "Vormittags Suche, danach die Inselpreise.\n\nSamir anrufen wegen [[Warum der Import langsam war]]."];

export const inbox = [
  ["Ask Jo whether guests may book too", "Jo fragen, ob auch Gäste buchen dürfen"],
  ["https://www.postgresql.org/docs/current/indexes-partial.html", "https://www.postgresql.org/docs/current/indexes-partial.html"],
  ["Search: what do people type when they mean a shackle?", "Suche: Was tippen Leute, wenn sie einen Schäkel meinen?"],
];

export const bookmarks = [
  { url: "https://www.conventionalcommits.org/", title: "Conventional Commits", description: ["A convention for commit messages.", "Eine Vereinbarung für Commit-Nachrichten."] },
  { url: "https://sqlite.org/whentouse.html", title: "Appropriate Uses For SQLite", description: ["When SQLite is enough.", "Wann SQLite reicht."] },
];

export const snippets = [
  { title: ["Logs of the stock service", "Logs des Lagerdienstes"], command: "docker logs -f --since 10m stock-service", project: "stock" },
  { title: ["Copy the database to the test shop", "Datenbank in den Testshop kopieren"], command: "pg_dump \"$LIVE\" | psql \"$TEST\"", project: "store" },
];

const skill = (name, description, body) => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;
export const skills = {
  "skills/shop-review/SKILL.md": skill("shop-review", "Reviews pull requests of the shop. Use it for changes to checkout, cart and prices.", "# What matters here\n\n1. Money is counted in cents, never in floating point.\n2. Every price shown comes from `prices.ts`.\n3. A failed payment must leave the cart as it was.\n\nName the line for every finding. Say what happens to a customer, not only what is wrong in the code."),
  "skills/release-notes/SKILL.md": skill("release-notes", "Writes release notes people outside the team understand. Use it before publishing a version.", "# Release notes\n\nBegin with what people notice. Leave out refactorings.\n\nSee [the example](example.md)."),
  "skills/release-notes/example.md": "## 2.8.0\n\n- You can now save a cart and finish it later.\n",
  "skills/sql-helper/SKILL.md": skill("sql-helper", "Explains slow queries and suggests indexes for PostgreSQL.", "# Slow queries\n\nAsk for `explain (analyze, buffers)` first. Never guess."),
};

export const reviewRule = { name: ["Shop, into main", "Shop, nach main"], repoPattern: "harborline/*", basePattern: "main" };
export const review = {
  repository: "harborline/shop",
  number: 412,
  report: [
    {
      summary: "Invoice payment works for the normal case. One path charges a customer twice, and a check is missing for orders above the limit.",
      findings: [
        { severity: "blocker", title: "A retry creates a second invoice", path: "src/checkout/invoice.ts", line: 48, text: "When the provider answers late, submit() runs again without the order's idempotency key. The customer then gets two invoices for one order. Pass order.id as the key." },
        { severity: "hint", title: "Limit is only checked in the browser", path: "src/checkout/limits.ts", line: 17, text: "Orders above 1,000 € must not be paid by invoice. The server accepts them. Repeat the check in createOrder." },
        { severity: "nit", title: "Text is not translated", path: "src/checkout/InvoiceForm.tsx", line: 92, text: "\"Company (optional)\" stays English in the German shop." },
      ],
    },
    {
      summary: "Der Rechnungskauf funktioniert im Normalfall. Ein Weg berechnet einem Kunden doppelt, und für Bestellungen über dem Limit fehlt eine Prüfung.",
      findings: [
        { severity: "blocker", title: "Ein neuer Versuch erzeugt eine zweite Rechnung", path: "src/checkout/invoice.ts", line: 48, text: "Antwortet der Anbieter spät, läuft submit() noch einmal ohne den Idempotenz-Schlüssel der Bestellung. Der Kunde bekommt dann zwei Rechnungen für eine Bestellung. Gib order.id als Schlüssel mit." },
        { severity: "hint", title: "Das Limit wird nur im Browser geprüft", path: "src/checkout/limits.ts", line: 17, text: "Bestellungen über 1.000 € dürfen nicht auf Rechnung gehen. Der Server nimmt sie an. Wiederhole die Prüfung in createOrder." },
        { severity: "nit", title: "Text ist nicht übersetzt", path: "src/checkout/InvoiceForm.tsx", line: 92, text: "„Company (optional)“ bleibt im deutschen Shop englisch." },
      ],
    },
  ],
};

/** Lines of the "manual" provider: key | label | unit | value | limit */
export const cloud = [
  { name: ["Shop hosting", "Hosting des Shops"], area: "shop", metrics: [["bandwidth", "Bandwidth", "Datenverkehr", "GB", 83, 100], ["builds", "Build minutes", "Build-Minuten", "min", 2140, 6000]] },
  { name: ["Shop database", "Datenbank des Shops"], area: "shop", metrics: [["storage", "Storage", "Speicher", "GB", 6.4, 10], ["compute", "Compute hours", "Rechenstunden", "h", 118, 190]] },
  { name: ["Club server", "Vereinsserver"], area: "club", metrics: [["traffic", "Traffic", "Datenverkehr", "TB", 1.1, 20]] },
];
