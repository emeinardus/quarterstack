# Skills

Ein Skill ist ein Ordner mit einer `SKILL.md` und, wenn du willst, weiteren Dateien (Skripte, Referenzen, Vorlagen). Quarterdeck speichert Skills im Claude-Skill-Format, bewahrt jede Version auf und lässt dich sie im Browser bearbeiten oder per Kommandozeile holen und hochladen.

## Das Format

`SKILL.md` beginnt mit einem Front-Matter-Block:

```
---
name: mein-skill
description: Sage, was der Skill tut und wann er benutzt werden soll.
---

Anweisungen in Markdown …
```

Name und Beschreibung werden **aus der `SKILL.md` gelesen** und nie doppelt eingegeben. Quarterdeck prüft sie bei jedem Speichern, Importieren und Hochladen:

| Regel | Folge |
| --- | --- |
| `SKILL.md` liegt oben im Ordner | Fehler |
| `name`: Kleinbuchstaben, Ziffern, Bindestriche, höchstens 64 Zeichen, ohne `anthropic` und `claude` | Fehler |
| `description`: nicht leer, höchstens 1.024 Zeichen, keine XML- oder HTML-Tags | Fehler |
| Dateipfade: relativ, Schrägstriche vorwärts, kein `.` oder `..`, keine versteckten Teile (mit Punkt am Anfang), keine Steuerzeichen oder `< > : " \| ? *`, höchstens 200 Zeichen, höchstens 8 Ebenen tief, keine zwei Pfade, die sich nur in der Groß-/Kleinschreibung unterscheiden | Fehler |
| Eine Datei, auf die `SKILL.md` verweist, fehlt | Warnung (wird trotzdem gespeichert) |

Fehler stoppen das Speichern und nennen die Datei; Warnungen werden angezeigt, der Skill wird gespeichert.

## Grenzen

Eine Datei höchstens 1 MiB, ein Skill höchstens 8 MiB und 100 Dateien, höchstens 50 Versionen je Skill (die ältesten fallen weg), ein ZIP höchstens 12 MiB. Die API nimmt auf `/api/v1/skills` Anfragen bis 12 MB an; alle anderen Endpunkte bleiben bei 1 MB.

## Versionen

Jede Änderung, die wirklich vom aktuellen Stand abweicht, erzeugt eine neue Version (identisch speichern fügt nichts hinzu). Jede Version kann eine Notiz tragen („pushed“, „imported“, dein eigener Text).

- **Vergleichen** zeigt, welche Dateien zwischen einer Version und der aktuellen hinzugekommen, entfallen oder geändert sind, und bei Textdateien einen Zeilenvergleich.
- **Wiederherstellen** spult nicht zurück: Die alte Version wird als neue aktuelle Version kopiert, nichts geht verloren.

## In der Web-App

*Mehr → Skills*: Liste mit Filter, neuer Skill (Name und Beschreibung; eine `SKILL.md`-Vorlage wird angelegt), Editor mit Dateiliste, Dateien hinzufügen und entfernen, Notiz je Version, ZIP-Export, Duplizieren, Löschen, Versionen und Zuordnung zu Projekten. Binärdateien werden aufgelistet, aber nicht angezeigt; beim Speichern bleiben sie unverändert.

## ZIP-Import und -Export

Der Export liefert ein ZIP mit einem Ordner, der wie der Skill heißt, darin die `SKILL.md`. Der Import akzeptiert dieses Layout, ein ZIP mit `SKILL.md` ganz oben oder mit genau einem obersten Ordner. Versteckte Dateien und Archivmüll (`__MACOSX`, `.DS_Store`, …) werden weggelassen. Der Server prüft den Index des Archivs **vor** dem Entpacken: unsichere Pfade, Links, zu viele oder zu große Einträge und abweichende Größenangaben werden abgelehnt. Mit „Ersetzen“ bekommt ein vorhandener Skill gleichen Namens eine neue Version; ohne wird ein Namenskonflikt abgelehnt (`409`).

## Wo Skills liegen, und was nie passiert

Skills liegen **in der Datenbank** (Dateien je Besitzer nach SHA-256 dedupliziert), nicht im Dateispeicher; so funktionieren sie auch auf Plattformen ohne Platte. Quarterdeck führt nie etwas aus einem Skill aus. Skills sind privat für ihren Besitzer.

## Kommandozeile

Lege unter *Mehr → Zugriffstoken* ein Token an (Berechtigung **Nur Skills** reicht), dann:

```
qd login --url https://dein-quarterdeck --token qd_pat_…
qd skills list
qd skills pull mein-skill --to ./mein-skill    # [--version 3] [--force]
qd skills push ./mein-skill                    # neuer Skill oder neue Version  [--no-replace]
qd skills check ./mein-skill                   # Prüfung ohne Netz gegen die obigen Regeln
qd logout
```

`qd login` prüft das Token und speichert Adresse und Token in `~/.config/quarterdeck/credentials.json` (Rechte 600; `QD_CREDENTIALS` oder `XDG_CONFIG_HOME` ändern den Ort). `QD_URL` und `QD_TOKEN` in der Umgebung haben Vorrang, praktisch für Skripte und CI. `pull` schreibt nie außerhalb des Zielordners und legt Dateien ohne Ausführungsrecht an. `push` lässt versteckte Dateien und Links weg und sagt das.

## Zugriffstoken

Persönliche Zugriffstoken sehen aus wie `qd_pat_…`. Gespeichert wird nur ein Hash; das Token wird einmal angezeigt. Pro Person sind 20 Token möglich, jedes mit Name, Berechtigung und optionalem Ablauf (1–3.650 Tage). *Skills* erreicht nur `/api/v1/skills…`; *Alles* erreicht alle deine Daten. **Kein Token kann je** Token anlegen oder löschen, sich an- oder abmelden oder Sitzungen verwalten; das geht nur im Browser. Token brauchen keinen CSRF-Header (sie sind keine Cookies). Die Liste zeigt die ersten Zeichen, die letzte Nutzung und den Ablauf; Widerrufen wirkt sofort.
