# Releases

Quarterstack zeigt dir für jedes beobachtete Repository, was seit dem letzten Release passiert ist, schlägt die nächste Version vor, hilft bei den Release Notes und legt das Release auf GitHub als **Entwurf** oder **veröffentlicht** an. In Quarterstack wird nichts gespeichert: GitHub ist die Quelle der Wahrheit.

## In der Web-App

*Mehr → Releases*. Jedes beobachtete Repository (siehe [GitHub](github.md)) ist eine Karte. Die Karten füllen sich nacheinander, während die Seite lädt.

- **Letztes Release** mit Datum und wie viele Commits auf dem Standard-Branch **danach** gekommen sind.
- **Versionsvorschlag** (unten) mit den Zahlen dahinter. Du kannst ihn frei ändern.
- **Entwürfe**, die auf GitHub liegen, jeweils mit dem Knopf *Veröffentlichen*.
- **Release vorbereiten** öffnet das Formular: Tag/Version, Ziel-Branch (Standard: der Standard-Branch des Repositorys), Titel (leer = Tag), Release Notes, *Vorabversion*, *als neuestes markieren*.
- **Notes von GitHub erzeugen** füllt die Notes mit den gemergten Pull Requests seit dem vorigen Release (die GitHub-Funktion *generate notes*). Den Text kannst du bearbeiten.
- **Als Entwurf speichern** legt einen Entwurf auf GitHub an; **Veröffentlichen** legt den Tag und das veröffentlichte Release an. **Auf GitHub passiert nichts, bevor du einen der beiden Knöpfe drückst.** Vor dem Veröffentlichen fragt Quarterstack nach.

Filter: nach Konto oder Organisation und *nur mit neuen Commits*. Archivierte Repositories werden ausgelassen.

## Versionsvorschlag

Aus den Commit-Nachrichten seit dem letzten Release, nach den Regeln von [Conventional Commits](https://www.conventionalcommits.org/):

| Commit | Erhöhung |
| --- | --- |
| `typ!:` oder eine Zeile `BREAKING CHANGE:` im Text | Major |
| `feat:` (auch `feat(bereich):`) | Minor |
| alles andere (`fix:`, `chore:`, Merge-Commits, …) | Patch |

Die größte Erhöhung gewinnt. Das Präfix des letzten Tags bleibt erhalten (`v1.2.3` → `v1.3.0`, `1.2.3` → `1.3.0`). Ohne bisheriges Release lautet der Vorschlag `v0.1.0`. Ohne neue Commits gibt es keinen Vorschlag, und wenn der letzte Tag keine Versionsnummer ist (`2024-fruehling`), trägst du die Version selbst ein. Der Vorschlag liest höchstens die letzten 100 Commits.

## Sicherheitsprüfungen

Bevor etwas geschrieben wird, prüft Quarterstack, dass

- der **Tag frei** ist: kein Tag mit diesem Namen und kein Release (auch kein Entwurf) dafür;
- der **Ziel-Branch existiert**;
- die Namen gültig sind (Tags: Buchstaben, Ziffern und `. _ / + -`, bis 100 Zeichen; kein `..`, keine Leerzeichen) und das Repository nicht archiviert ist.

Beim Veröffentlichen eines Entwurfs wird noch einmal geprüft, ob sein Tag weiterhin frei ist.

## Doppelklick und Wiederholung

Das Veröffentlichen braucht einen **`Idempotency-Key`**-Header (die Web-App sendet pro Absenden einen). Eine wiederholte Anfrage mit demselben Schlüssel liefert die **erste Antwort** (Status `200` und Header `Idempotent-Replayed: true`) und legt nichts Neues an. Derselbe Schlüssel für eine andere Anfrage (anderer Tag, Text oder Entwurf statt Veröffentlichung) wird abgelehnt (`409`); eine noch laufende Anfrage wird mit `409` beantwortet. Auch verschiedene Schlüssel für denselben Tag zur gleichen Zeit können nicht zwei Releases erzeugen. Schlüssel werden 7 Tage aufbewahrt. Eine fehlgeschlagene Anfrage gibt ihren Schlüssel wieder frei, du kannst sie also wiederholen.

## GitHub-Rechte

Ein Release anzulegen braucht **Schreibrechte**: bei der OAuth-App den Scope `repo` (der Standard von `GITHUB_SCOPES`) und eine Schreibrolle im Repository, bei einer GitHub App *Contents: Read and write*. Ohne sie sagt Quarterstack das (`403`) und ändert nichts. Die einzigen Anfragen, die auf GitHub etwas ändern, sind:

| Anfrage | Wann |
| --- | --- |
| `POST /repos/{owner}/{repo}/releases` | *Als Entwurf speichern* und *Veröffentlichen* im Formular |
| `PATCH /repos/{owner}/{repo}/releases/{id}` | *Veröffentlichen* bei einem Entwurf (setzt `draft: false`) |
| `POST /repos/{owner}/{repo}/releases/generate-notes` | *Notes erzeugen* (schreibt nichts) |

Ein Test schlägt fehl, wenn der Code eine andere ändernde Anfrage sendet.

## Noch nicht dabei

Die Notes mit Claude formulieren (braucht den Review-Runner, ein späterer Teil dieses Sprints) und Releases über mehrere GitHub-Konten in einer Liste über den Filter hinaus.
