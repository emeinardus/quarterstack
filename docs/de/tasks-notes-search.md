# Aufgaben, Notizen und Suche

## Aufgaben

Eine Aufgabe gehört zu genau einem Projekt (lege zuerst ein Projekt an). Aufgaben sind privat für die Person, die sie angelegt hat.

| Feld | Bedeutung |
| --- | --- |
| title | 1–200 Zeichen, Pflicht |
| description | optional, bis 10.000 Zeichen |
| status | `open` (Standard), `in_progress`, `done` |
| priority | `low`, `medium` (Standard), `high` |
| dueDate | optional, ein echtes Kalenderdatum `YYYY-MM-DD` (2026-02-30 wird abgelehnt) |
| projectId | Pflicht; lässt sich auf ein anderes deiner Projekte ändern |

Listen lassen sich nach Projekt, Status (kommagetrennt), Priorität und „fällig bis einschließlich“ filtern und werden mit Cursor geblättert. Aufgaben ohne Fälligkeit passen nie auf einen Fälligkeitsfilter. Wird ein Projekt gelöscht, verschwinden seine Aufgaben.

**Web-App, „Heute“:** offene Aufgaben, gruppiert in *Überfällig*, *Heute*, *Demnächst* und *Ohne Datum*. Die Checkbox schließt eine Aufgabe ab; ein Tipp auf den Titel öffnet alle Felder zum Bearbeiten. „Erledigte anzeigen“ listet die letzten 30 erledigten Aufgaben. Der Tag richtet sich nach der Zeitzone des Browsers.

## Notizen

Markdown-Notizen, optional einem Projekt zugeordnet.

| Feld | Bedeutung |
| --- | --- |
| title | 1–200 Zeichen, Pflicht |
| body | Markdown, bis 200.000 Zeichen |
| projectId | optional; wird das Projekt gelöscht, bleibt die Notiz erhalten und ist danach keinem Projekt zugeordnet |

**Web-App, „Wissen“:** Die Notiz öffnet sich in einem großen Editor, der sie zeigt, wie sie aussehen wird, mit einer Leiste für Überschriften, fett, kursiv, durchgestrichen, Code, Listen, Checklisten, Zitate, Codeblöcke, Links, Links zu Notizen, Tabellen und Linien. Markdown geht auch beim Tippen: `# ` macht eine Überschrift, `- ` eine Liste, `[[Titel]]` einen Link zu einer Notiz. Ein Klick auf einen Notiz-Link öffnet sie, Strg oder Cmd und ein Klick einen Web-Link.

- **Speichert von selbst**, kurz nachdem du aufhörst zu tippen, auch wenn du die Notiz verlässt. Ein neuer Titel wird mit *Speichern* gespeichert, weil sich Links in anderen Notizen mitändern.
- **Bleibt Markdown.** Notizen werden als Markdown gespeichert; *Als Markdown bearbeiten* zeigt den Text selbst. Notizen mit Teilen, die der Editor nicht kennt (HTML, Link-Referenzen), öffnen sich als Text, damit nichts verloren geht.
- **Mehr Platz:** *Liste ausblenden* gibt dem Editor die ganze Breite.
- HTML in einer Notiz wird als einfacher Text angezeigt und nie ausgeführt. Bilder werden von `https`-Adressen gezeigt.

## Erfassen

Der „+“-Knopf öffnet ein schnelles Formular für einen Gedanken (geht in die Inbox), eine Aufgabe (Titel, Projekt, optional Fälligkeit) oder eine Notiz. Die Projektliste endet mit *Neues Projekt …*: Das Projekt wird zusammen mit der Aufgabe oder Notiz angelegt (dafür braucht es eine Verbindung).

## Suche

Eine Suche über **Projekte, Aufgaben und Notizen** der angemeldeten Person (`GET /api/v1/search`, Suchfeld oben in „Wissen“).

- Jedes Wort der Anfrage muss im Titel oder Text vorkommen; Groß- und Kleinschreibung ist egal, Umlaute funktionieren („büro“ findet „Büro“). Wörter passen auch mitten in anderen Wörtern.
- Treffer, bei denen alle Wörter im Titel stehen, kommen zuerst, danach die zuletzt geänderten.
- `%` und `_` sind gewöhnliche Zeichen. Bis zu 8 Wörter und 200 Zeichen je Anfrage; standardmäßig 20 Treffer, höchstens 50.
- Nur die ersten 20.000 Zeichen eines Textes sind durchsuchbar.
- Der eingebaute Index verhält sich auf SQLite und PostgreSQL gleich und wird beim Anlegen, Ändern und Löschen aktuell gehalten. Er hängt hinter dem Port `SearchIndex` (`packages/core/src/ports/search.ts`); eine eigene Suchmaschine kann ihn ersetzen, ohne den Rest anzufassen.
