# Skills

Ein Skill ist ein Ordner mit einer `SKILL.md` und, wenn du willst, weiteren Dateien (Skripte, Referenzen, Vorlagen). Quarterstack hält Skills im Claude-Skill-Format in einem **GitHub-Repository von dir**, bewahrt Versionen auf und lässt dich sie im Browser bearbeiten oder per Kommandozeile holen und hochladen.

## Das Repository

Der Skill-Manager beginnt mit der Wahl eines Repositorys. Ohne Repository lässt sich nichts anlegen oder ändern.

1. [Verbinde GitHub](github.md), falls noch nicht geschehen. Die Seite *Skills* führt dich hin und danach zurück.
2. Wähle ein Repository aus der Liste (angezeigt werden die, in die das Konto schreiben darf) oder lege unter *Neu anlegen* eins an: Name, Besitzer (du oder eine Organisation), privat oder öffentlich. Vorgabe ist privat.

Danach gilt:

- **Das Repository ist die Quelle.** Jede Änderung in Quarterstack wird zuerst ein Commit auf dem Standard-Branch, mit dem verbundenen Konto als Autor. Scheitert der Commit, ändert sich auch in Quarterstack nichts.
- **Änderungen auf GitHub werden übernommen**, wenn du die Seite *Skills* öffnest, *Aktualisieren* drückst, etwas speicherst oder `qs skills list` und `qs skills pull` benutzt. Reviews nehmen den zuletzt übernommenen Stand.
- **Ordner.** Jeder Ordner mit einer `SKILL.md` ist ein Skill, egal wo er im Repository liegt (auch `.claude/skills/…`). Neue Skills kommen dorthin, wo die meisten schon liegen, sonst nach `skills/<name>/`. Andere Dateien im Repository fasst Quarterstack nicht an. Versteckte Dateien und Links in einem Skill-Ordner bleiben dort, werden aber nicht angezeigt.
- **Umbenennen** benennt auch den Ordner um, wenn er wie der Skill hieß. **Löschen** löscht den Ordner; der Verlauf auf GitHub behält ihn.
- **Zur gleichen Zeit geändert?** Hat sich der Skill auf GitHub geändert, seit du ihn geöffnet hast, wird deine Änderung mit einem Hinweis abgelehnt, statt die andere zu überschreiben.
- **Nicht nutzbare Ordner** (ungültige `SKILL.md`, zu groß, doppelter Name) nennt die Seite mit Grund. War der Skill vorher gültig, bleibt der letzte gültige Stand nutzbar.
- **Anderes Repository.** *Ändern* kopiert deine Skills in das neue Repository; das alte bleibt, wie es ist. Haben beide einen Skill gleichen Namens, gilt der aus dem neuen. Skills aus der Zeit vor dem Repository werden beim ersten Verbinden genauso hineinkopiert.

**Rechte.** Mit einer OAuth-App reicht der Standard `GITHUB_SCOPES=repo` (`public_repo` nur für öffentliche Repositories). Eine GitHub App braucht *Contents: read and write* und zum Anlegen von Repositories *Administration: read and write*; sie muss für das Repository installiert sein. Ein geschützter Branch, der nur Pull Requests zulässt, geht nicht.

Unterstützt wird derzeit GitHub (auch GitHub Enterprise Server). Die Anbindung steckt hinter einer Schnittstelle (`SkillHost`), damit andere Git-Anbieter folgen können.

## Das Format

`SKILL.md` beginnt mit einem Front-Matter-Block:

```
---
name: mein-skill
description: Sage, was der Skill tut und wann er benutzt werden soll.
---

Anweisungen in Markdown …
```

Name und Beschreibung werden **aus der `SKILL.md` gelesen** und nie doppelt eingegeben. Quarterstack prüft sie bei jedem Speichern, Importieren und Hochladen:

| Regel | Folge |
| --- | --- |
| `SKILL.md` liegt oben im Ordner | Fehler |
| `name`: Kleinbuchstaben, Ziffern, Bindestriche, höchstens 64 Zeichen, ohne `anthropic` und `claude` | Fehler |
| `description`: nicht leer, höchstens 1.024 Zeichen, keine XML- oder HTML-Tags | Fehler |
| Dateipfade: relativ, Schrägstriche vorwärts, kein `.` oder `..`, keine versteckten Teile (mit Punkt am Anfang), keine Steuerzeichen oder `< > : " \| ? *`, höchstens 200 Zeichen, höchstens 8 Ebenen tief, keine zwei Pfade, die sich nur in der Groß-/Kleinschreibung unterscheiden | Fehler |
| Eine Datei, auf die `SKILL.md` verweist, fehlt | Warnung (wird trotzdem gespeichert) |

Fehler stoppen das Speichern und nennen die Datei; Warnungen werden angezeigt, der Skill wird gespeichert.

## Grenzen

Eine Datei höchstens 1 MiB, ein Skill höchstens 8 MiB und 100 Dateien, höchstens 50 Versionen je Skill (die ältesten fallen in Quarterstack weg, nicht auf GitHub), ein ZIP höchstens 12 MiB, höchstens 200 Skills je Repository. Die API nimmt auf `/api/v1/skills` Anfragen bis 12 MB an; alle anderen Endpunkte bleiben bei 1 MB.

## Versionen

Jede Änderung, die wirklich vom aktuellen Stand abweicht, erzeugt eine neue Version (identisch speichern fügt nichts hinzu). Jede Version kann eine Notiz tragen („pushed“, „imported“, dein eigener Text).

- **Vergleichen** zeigt, welche Dateien zwischen einer Version und der aktuellen hinzugekommen, entfallen oder geändert sind, und bei Textdateien einen Zeilenvergleich.
- **Wiederherstellen** spult nicht zurück: Die alte Version wird als neue aktuelle Version kopiert, nichts geht verloren.

## In der Web-App

*Mehr → Skills*: Liste mit Filter, neuer Skill (Name und Beschreibung; eine `SKILL.md`-Vorlage wird angelegt), Editor mit Dateiliste, Dateien hinzufügen und entfernen, Notiz je Version, ZIP-Export, Duplizieren, Löschen, Versionen und Zuordnung zu Projekten. Binärdateien werden aufgelistet, aber nicht angezeigt; beim Speichern bleiben sie unverändert.

## ZIP-Import und -Export

Der Export liefert ein ZIP mit einem Ordner, der wie der Skill heißt, darin die `SKILL.md`. Der Import akzeptiert dieses Layout, ein ZIP mit `SKILL.md` ganz oben oder mit genau einem obersten Ordner. Versteckte Dateien und Archivmüll (`__MACOSX`, `.DS_Store`, …) werden weggelassen. Der Server prüft den Index des Archivs **vor** dem Entpacken: unsichere Pfade, Links, zu viele oder zu große Einträge und abweichende Größenangaben werden abgelehnt. Mit „Ersetzen“ bekommt ein vorhandener Skill gleichen Namens eine neue Version; ohne wird ein Namenskonflikt abgelehnt (`409`).

## Die Arbeitskopie, und was nie passiert

Die Datenbank hält eine Arbeitskopie der Skills und ihrer letzten Versionen, damit Suche, Reviews und die Web-App nicht bei jedem Aufruf GitHub fragen. Einen anderen Speicherort (Dateien, S3) gibt es nicht. Trennst du das GitHub-Konto, bleibt die Kopie lesbar, bis du wieder ein Repository wählst. Quarterstack führt nie etwas aus einem Skill aus. Skills sind privat für ihren Besitzer.

## Kommandozeile

Lege unter *Mehr → Zugriffstoken* ein Token an (Berechtigung **Nur Skills** reicht), dann:

```
qs login --url https://dein-quarterstack --token qs_pat_…
qs skills list
qs skills pull mein-skill --to ./mein-skill    # [--version 3] [--force]
qs skills push ./mein-skill                    # neuer Skill oder neue Version  [--no-replace]
qs skills check ./mein-skill                   # Prüfung ohne Netz gegen die obigen Regeln
qs logout
```

`qs login` prüft das Token und speichert Adresse und Token in `~/.config/quarterstack/credentials.json` (Rechte 600; `QS_CREDENTIALS` oder `XDG_CONFIG_HOME` ändern den Ort). `QS_URL` und `QS_TOKEN` in der Umgebung haben Vorrang, praktisch für Skripte und CI. `pull` schreibt nie außerhalb des Zielordners und legt Dateien ohne Ausführungsrecht an. `push` lässt versteckte Dateien und Links weg und sagt das.

## Zugriffstoken

Persönliche Zugriffstoken sehen aus wie `qs_pat_…`. Gespeichert wird nur ein Hash; das Token wird einmal angezeigt. Pro Person sind 20 Token möglich, jedes mit Name, Berechtigung und optionalem Ablauf (1–3.650 Tage). *Skills* erreicht nur `/api/v1/skills…`; *Alles* erreicht alle deine Daten. **Kein Token kann je** Token anlegen oder löschen, sich an- oder abmelden oder Sitzungen verwalten; das geht nur im Browser. Token brauchen keinen CSRF-Header (sie sind keine Cookies). Die Liste zeigt die ersten Zeichen, die letzte Nutzung und den Ablauf; Widerrufen wirkt sofort.
