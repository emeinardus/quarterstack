# Sicherung und Umzug auf eine andere Datenbank

`qs db export` schreibt **alle Daten** der Instanz in eine Datei; `qs db import` lädt so eine Datei in eine leere Datenbank. Nutze es für Sicherungen und für den Umzug zwischen Datenbanken, etwa von SQLite auf PostgreSQL oder von eigenem PostgreSQL zu Neon.

Nur deine eigenen Daten, lesbar auch ohne Quarterstack: [Daten exportieren](account.md#daten-exportieren).

## Export

```
qs db export                      # quarterstack-export-JJJJ-MM-TT.ndjson
qs db export --out backup.ndjson
```

Führe es dort aus, wo `quarterstack.env` liegt (in Docker: `docker compose run --rm quarterstack qs db export --out /data/backup.ndjson`). Es überschreibt nie eine Datei und legt sie mit **Rechten 600** an.

Die Datei hat eine JSON-Zeile je Datensatz, nach einer Kopfzeile mit Format, Quarterstack-Version, Datenbanktyp und der Liste der angewendeten Migrationen. Sie enthält:

- alles, was du angelegt hast: Bereiche, Projekte, Aufgaben, Notizen mit Links und Tags, Inbox, Lesezeichen, Skills mit allen Versionen, Suchindex, Benachrichtigungen und ihre Einstellungen, Einstellungen des Tagesüberblicks;
- GitHub-Verbindungen, verfolgte Repositories und bisher gelesene Pull Requests und Issues, Review-Regeln und -Läufe, Cloud-Konten und ihre Messwerte, Release-Aktionen;
- Personen und ihre Anmeldedaten: **Passwort-Hashes, Hashes der Zugriffstoken und die verschlüsselten Token** (GitHub, Cloud-Konten), Push-Geräte.

Nicht enthalten: **Sitzungen**. Nach einem Umzug melden sich alle neu an.

> Die Datei ist so sensibel wie `quarterstack.env`. Bewahre sie verschlüsselt auf, schicke sie nicht per E-Mail und lösche sie nach dem Umzug.

## Import

1. Installiere **dieselbe Quarterstack-Version**, die die Datei geschrieben hat. Ein Import braucht identische Migrationen; sonst sagt er das und bricht ab.
2. Zeige mit `DATABASE_URL` auf die neue, **leere** Datenbank (SQLite-Datei, PostgreSQL, Neon, Supabase, …) und behalte, wenn möglich, **denselben `ENCRYPTION_KEY`** und `SESSION_SECRET`.
3. `qs db import backup.ndjson`. Das Schema wird automatisch angelegt, dann werden die Datensätze in **einer Transaktion** eingefügt: Entweder wird alles importiert oder nichts.

Der Import lehnt ab: eine Datenbank, die schon Daten hat, eine Datei anderen Formats oder anderen Schemas, Zeilen unbekannter Tabellen oder Spalten und Zeilen in falscher Reihenfolge. Tabellen- und Spaltennamen aus der Datei werden gegen das echte Schema geprüft, bevor etwas eingefügt wird.

### Der Verschlüsselungsschlüssel

Token in der Datei (GitHub, Cloud-Konten, das Claude-Token für Reviews) sind mit `ENCRYPTION_KEY` verschlüsselt. Die Kopfzeile enthält einen kurzen Fingerabdruck davon. Ist der Schlüssel im Ziel ein anderer, klappt der Import trotzdem und warnt dich: Diese Token sind dann nicht lesbar, und du verbindest GitHub neu und gibst die Zugangsdaten deiner Cloud-Konten noch einmal ein (die Konten bleiben mit einem Hinweis gelistet). Alles andere bleibt unberührt. Ein anderes `SESSION_SECRET` schadet nicht; Sitzungen werden ohnehin nicht übertragen.

## Umzug von SQLite auf PostgreSQL

1. Stoppe die Instanz (oder nimm in Kauf, dass Änderungen nach dem Export verloren gehen).
2. `qs db export --out umzug.ndjson`
3. Setze `DATABASE_URL=postgres://…` in `quarterstack.env`, behalte die Schlüssel.
4. `qs db import umzug.ndjson`, dann starte Quarterstack. Alle melden sich neu an.

Der Rückweg geht genauso. Datum, Zahlen und Text sind in beiden Datenbanken gleich, es wird also nichts umgewandelt.

## Sicherungen

Bei SQLite ist das Kopieren der Datenbankdatei bei gestoppter Instanz ebenfalls eine Sicherung. Bei PostgreSQL sind die Sicherungen deines Anbieters das bessere Werkzeug. `qs db export` ist die **portable** Kopie: Sie funktioniert überall gleich, du kannst sie lesen, und sie ist der einzige Weg zwischen Datenbanktypen. Bewahre daneben eine Kopie von `quarterstack.env` auf (mindestens `ENCRYPTION_KEY`).

## Nicht enthalten

- Kein Export einer einzelnen Person oder eines einzelnen Projekts (nur die ganze Instanz).
- Keine zeitgesteuerten Sicherungen; rufe den Befehl aus deinem eigenen Cron oder Timer auf.
- Kein Zusammenführen mit einer Datenbank, die schon Daten hat.
