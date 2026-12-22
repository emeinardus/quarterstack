# Alltag: Snippets, Fokus, Standup, Offline, Graph

## Snippets

Befehle und Texte, die du immer wieder brauchst, unter *Snippets*, auf Wunsch einem Projekt zugeordnet. ⌘K / Strg+K findet sie über den Titel; Enter kopiert.

## Fokus-Block

Auf der Startseite: 30, 60 oder 120 Minuten (die API nimmt 5 bis 480). Währenddessen gibt es keine Push-Nachrichten, und Benachrichtigungs-Mails warten; der Posteingang füllt sich weiter. Beendest du den Block, gehen die wartenden Mails sofort raus. Läuft er einfach ab, gehen sie mit dem nächsten Lauf des Zeitplaners raus (jede Minute beim internen, sonst mit deinem Cron-Aufruf). Ganz ohne Zeitplaner gehen sie raus, wenn du die App das nächste Mal öffnest.

## Standup

*Standup* zeigt, was du gemacht hast, eine Karte pro Tag: deine Commits, erledigte Aufgaben, Aufgaben in Arbeit, Pull Requests, gepostete Reviews und geänderte Notizen. Wähle zwei Tage, drei, eine Woche oder einen Monat, geh mit *Ältere Tage zeigen* weiter zurück und kopiere einen Tag oder alles als Text. An einem Tag ohne etwas steht *Kein Eintrag*.

- **Tage werden gespeichert.** Aufgaben und Notizen wissen nur, wann sie zuletzt geändert wurden. Deshalb wird jeder Tag gespeichert und bleibt, wie er war, auch wenn du später an der Aufgabe weiterarbeitest. Der Scheduler speichert den Vortag; ohne Scheduler passiert das beim Öffnen der Seite. Der heutige Tag wird nach fünf Minuten oder mit *Aktualisieren* neu nachgesehen.
- **Commits** sind deine auf den Standard-Branches deiner ausgewählten Repositories, gelesen von GitHub. Später gepushte oder gemergte Commits kommen noch eine Woche lang an dem Tag dazu, an dem sie geschrieben wurden.
- **Ein Tag** geht von Mitternacht bis Mitternacht in deiner [Zeitzone](account.md).

API: `GET /api/v1/reports/standup/days?days=3` (1 bis 31; `before=2026-01-31` für ältere, `refresh=true` für einen frischen Blick auf heute). `GET /api/v1/reports/standup?since=24h` (1h bis 168h) liefert weiterhin eine Zusammenfassung ohne Commits.

## Offline

Nachdem du die App einmal mit Netz geöffnet hast, startet sie auch ohne und zeigt Projekte, Aufgaben, Notizen, Inbox und Lesezeichen so, wie sie auf diesem Gerät zuletzt geladen wurden. Offline Erfasstes bleibt auf dem Gerät und wird gesendet, sobald das Netz zurück ist. Was so nicht mehr angelegt werden kann (etwa weil das Projekt gelöscht wurde), landet in der Inbox, Langes in mehreren Einträgen; es hält die anderen nicht auf. Bricht die Verbindung genau während des Sendens ab, kann ein Eintrag doppelt ankommen. Die gespeicherten Daten gehören einer Person: Sie werden entfernt, wenn sie sich abmeldet, wenn ihre Sitzung beendet ist und wenn sich jemand anderes anmeldet. Abmelden ohne Netz entfernt sie sofort und beendet die Sitzung auf dem Server beim nächsten Start mit Netz. Noch nicht Gesendetes bleibt unverschlüsselt auf dem Gerät, bis sich die Person wieder anmeldet. Einstellungen, Tokens und Zugangsdaten werden nie gespeichert. Braucht HTTPS (oder localhost); unter einer reinen http-Adresse geht alles andere, nur nicht offline.

## Graph

Eine geöffnete Notiz zeigt eine kleine Zeichnung, worauf sie verweist und was auf sie verweist. Leere Kreise sind Notizen, die es noch nicht gibt.
