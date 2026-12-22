# Projekte und Bereiche

## Bereiche

Bereiche gruppieren Projekte (später auch Cloud-Konten und Review-Regeln), zum Beispiel einen pro Kunde, Verein oder Nebenprojekt. **Kein Bereich ist vorgegeben**; eine frische Instanz hat keinen. Jeder Bereich hat einen Namen und einen URL-tauglichen Slug, der pro Person eindeutig ist. Es gibt ein Standard-Theme; Bereiche haben keine Farben oder Logos.

## Projekte

| Feld | Bedeutung |
| --- | --- |
| name | 1–120 Zeichen |
| description | optional, bis 2000 Zeichen |
| status | `active`, `planned`, `paused`, `archived` |
| areaId | optionaler Bereich |
| startDate, targetDate | optional, `YYYY-MM-DD`; Ziel nicht vor Start |

Projekte gehören der Person, die sie angelegt hat; andere sehen sie nicht. Listen werden mit Cursor geblättert (`limit`, `cursor`, `nextCursor`) und lassen sich nach `status` (kommagetrennt) und `area` filtern.

In der Web-App: **Projekte** zeigt aktive, geplante und pausierte Projekte, einen Bereichsfilter, ein Feld zum Anlegen von Projekten und eins für Bereiche. Das Menü neben einem Projekt verschiebt es in einen **anderen Bereich** oder in keinen. *Archivieren* (mit Rückfrage) nimmt ein Projekt aus den Listen; *Archivierte Projekte* unter der Liste zeigt sie, und *Wiederherstellen* holt eins zurück.
