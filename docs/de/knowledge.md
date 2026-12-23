# Wissen: Inbox, Tagesnotizen, Links, Tags, Lesezeichen

Das ist der „Second Brain“-Teil von Quarterstack, in der Web-App unter **Wissen**. Alles hier gehört der angemeldeten Person; andere Nutzer sehen es nie. Einfache Notizen, Aufgaben und die Suche stehen in [Aufgaben, Notizen und Suche](tasks-notes-search.md).

## Inbox

Erst erfassen, später sortieren. Alles, was ankommt, landet in der Inbox: über den **+**-Knopf (Art *Gedanke*), über das Teilen-Menü des Handys (unten) oder über die API.

| Art | So wird sie gewählt |
| --- | --- |
| `thought` | Standard |
| `link` | der Text ist genau eine Webadresse |
| `snippet` | du oder ein API-Client legen es fest |

Ein Eintrag fasst bis zu 10.000 Zeichen. Offene Einträge stehen mit den neuesten oben; der Reiter zeigt, wie viele offen sind. Jeder offene Eintrag kann werden:

- eine **Notiz** (Titel aus der ersten Zeile, Inhalt ist der Text, auf Wunsch in einem Projekt),
- eine **Aufgabe** in einem Projekt deiner Wahl,
- ein **Lesezeichen** (nur mit Webadresse),
- oder **archiviert** bzw. **gelöscht** werden.

Ein sortierter Eintrag bleibt unter *Bereits sortierte Einträge anzeigen* und sagt, was daraus wurde. Offene Einträge findet die Suche, sortierte nicht (dafür das, was daraus wurde).

## Tagesnotizen

*Heute* öffnet die Notiz von heute und legt sie beim ersten Mal an. Der Titel ist das Datum (`2026-12-21`), es gibt eine pro Person und Tag, und sie ist eine ganz normale Notiz. Der Tag richtet sich nach der Zeitzone des Browsers. Tagesnotizen stehen nicht in der Hauptliste; die letzten sieben erscheinen unter *Tagesnotizen*.

## `[[Links]]` und Rückverweise

Schreibe `[[Titel]]` oder `[[Titel|angezeigter Text]]` in eine Notiz, um auf eine andere zu verweisen. Titel werden ohne Beachtung von Groß- und Kleinschreibung und überzähligen Leerzeichen verglichen.

- In der Vorschau öffnet der Link die Notiz. Gibt es sie noch nicht, wird sie mit diesem Titel angelegt.
- Unter *Verweise* listet die Notiz ihre Links auf (noch nicht angelegte sind markiert); unter *Verweise auf diese Notiz* stehen die Notizen, die auf sie zeigen (Rückverweise).
- **Umbenennen** einer Notiz schreibt `[[Alter Titel]]` in deinen anderen Notizen auf den neuen Titel um, aber nur, wenn keine andere Notiz mehr den alten Titel trägt. Code-Stellen bleiben unberührt.
- Links in Code, Codeblöcken und gewöhnlichen Markdown-Links werden ignoriert. Eine Notiz behält höchstens 200 verschiedene Links.

**Zur Graph-Ansicht:** Quarterstack zeichnet keinen Graphen. Links und Rückverweise erscheinen als Listen an jeder Notiz; das reicht zum Folgen und Finden von Zusammenhängen, ist aber keine Karte aller Notizen.

## Tags

Schreibe `#tag` in eine Notiz. Ein Tag beginnt mit einem Buchstaben oder `_`, darf Buchstaben, Ziffern, `_`, `-` und `/` enthalten, ist höchstens 40 Zeichen lang und wird klein gespeichert. Er zählt nur am Wortanfang, also sind `seite#anker`, Überschriften (`# Titel`), Code und Links keine Tags. Eine Notiz behält höchstens 50 Tags.

Die Chips über der Notizliste zeigen alle Tags mit Anzahl; ein Tipp filtert die Liste, ebenso ein Tipp auf einen `#tag` in der Vorschau.

## Lesezeichen

Speichere eine Webadresse mit *Speichern*. Der Server liest dann Titel und Beschreibung der Seite (zuerst Open Graph, dann `<title>` und das Beschreibungs-Meta-Tag). Was du selbst als Titel oder Beschreibung angibst, gilt immer.

| Regel | Wert |
| --- | --- |
| Erlaubt | `http` und `https`, bis 2.000 Zeichen, kein Benutzername oder Passwort in der Adresse |
| Dieselbe Adresse zweimal | wird abgelehnt; der Teil nach `#` zählt nicht |
| Seite nicht lesbar | das Lesezeichen bleibt; ein kurzer, unbedenklicher Grund erscheint (*Seite nicht gelesen: …*), *Neu lesen* versucht es erneut |
| Grenzen beim Lesen | 6 Sekunden, höchstens 256 KB, nur HTML-Seiten, höchstens 3 Weiterleitungen |

### Schutz vor dem Lesen interner Adressen (SSRF)

Der Server ruft Adressen ab, die ein Nutzer getippt hat. Er darf dabei nicht dazu gebracht werden, dein internes Netz zu lesen. Standardmäßig verweigert er:

- Adressen auf diesem Rechner, in privaten Netzen (`10.x`, `172.16–31.x`, `192.168.x`), Link-Local (auch die Cloud-Metadaten-Adresse `169.254.169.254`), Carrier-Grade-NAT, Multicast und die IPv6-Entsprechungen, auch versteckt als IPv4-gemapptes IPv6 oder als eine einzige Zahl (`2130706433`);
- andere Ports als 80 und 443;
- Weiterleitungen auf eines davon; jede Weiterleitung wird neu geprüft, und die Prüfung geschieht im Moment des Verbindens, ein später anders aufgelöster Name hilft also nicht.

Einstellungen (siehe [Konfiguration](configuration.md)):

| Schlüssel | Standard | Bedeutung |
| --- | --- | --- |
| `BOOKMARK_FETCH` | `true` | `false`: der Server ruft nie Seiten ab; Titel gibst du selbst an. |
| `BOOKMARK_ALLOW_PRIVATE_HOSTS` | `false` | `true` erlaubt lokale Adressen und beliebige Ports. Nur für Entwicklung oder ein vertrauenswürdiges Intranet. |

## Vom Handy teilen

Ist die Web-App installiert (PWA), erscheint Quarterstack im Teilen-Menü des Handys. Wer eine Seite teilt, landet in *Erfassen* mit Titel, Text und Adresse schon als *Gedanke* ausgefüllt; ein Tipp speichert in die Inbox. Browser ohne Unterstützung für Share Targets zeigen es nicht an.

## Suche

Die Suche oben in *Wissen* umfasst jetzt Projekte, Aufgaben, Notizen, **Lesezeichen** und **offene Inbox-Einträge**. In der API nimmt `kind` die Werte `project`, `task`, `note`, `bookmark`, `inbox`.

## API

Siehe [API](api.md): `/notes` (Filter `tag`, `daily`; `/notes/tags`, `/notes/daily/{date}`, `/notes/by-title`, `/notes/{id}/links`), `/inbox`, `/bookmarks`.
