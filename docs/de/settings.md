# Einstellungsseite

**Mehr → Einstellungen** (`/settings`) ändert die Konfiguration der Instanz im Browser. Sie ist nur für die Rolle **Admin** (die erste angemeldete Person); Zugriffstoken können sie nicht nutzen.

## Was du tun kannst

- Alle Konfigurationsschlüssel nach Gruppen sehen, mit Beschreibung und dem gespeicherten Wert einfacher Schlüssel.
- Einen Wert ändern oder entfernen. Leere ein einfaches Feld, um den Schlüssel zu entfernen.
- **Geheime Werte ersetzen oder entfernen** (Client-Secrets, API-Schlüssel, Passwörter). Ein Secret wird nie angezeigt: Die Seite sagt nur *gesetzt* oder *nicht gesetzt*, und der Server schickt es nie.
- Schlüssel nach Name oder Beschreibung suchen.
- Den **Verlauf** sehen: welcher Schlüssel wann und von wem gesetzt oder entfernt wurde. Die Werte werden nie festgehalten.

## So wird eine Änderung gespeichert

1. Der Server baut die Konfigurationsdatei so, wie sie nach deiner Änderung wäre, und **lädt sie als Ganzes**. Würde das scheitern (falscher Wert, fehlender Partnerschlüssel), wird nichts geschrieben, und du siehst, welcher Schlüssel falsch ist.
2. Die Datei wird in einem Schritt ersetzt und behält ihre Rechte nur für den Besitzer. Kommentare und unbekannte Schlüssel bleiben.
3. Die Seite zeigt **Neustart nötig**. Änderungen gelten nach einem Neustart, weil der laufende Prozess seine Konfiguration nur beim Start liest.

## Neustart

Der Knopf **Jetzt neu starten** erscheint nur, wenn etwas den Server wieder startet: Das Docker-Image setzt `QD_SUPERVISED=1` (Docker holt einen beendeten Container mit seiner `restart`-Regel zurück). Überall sonst (ein einzelner `node`-Prozess, systemd ohne `Restart=`) startest du den Server selbst neu, oder du setzt `QD_SUPERVISED=1`, sobald dein Prozessmanager ihn neu startet. Die Seite lädt neu, sobald der Server wieder antwortet.

## Was hier nicht geändert wird

| Fall | Grund |
| --- | --- |
| `DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `ENCRYPTION_KEY_PREVIOUS` (als *gesperrt* markiert) | Ein falscher Wert sperrt alle aus oder macht gespeicherte Token unlesbar. Ändere sie in der Datei wie in der [Konfiguration](configuration.md) beschrieben; eine Datenbank ziehst du mit [Export und Import](backup-and-move.md) um. |
| `QD_PLUGINS`, `REVIEW_CLAUDE_BIN` (als *gesperrt* markiert) | Sie nennen Programme, die der Server ausführt. Wer das darf, hat Zugriff auf den Server selbst: Ändere sie in der Datei oder der Umgebung. |
| Schlüssel, die die Plattform setzt: Prozess-Umgebung oder `KEY_FILE`-Secrets (als *von der Plattform* markiert) | Sie haben Vorrang vor der Datei, eine Änderung hier hätte keine Wirkung. Ändere sie dort, wo sie gesetzt werden. |
| Serverless-Plattformen wie Vercel | Die Plattform verwaltet die Umgebung; die Seite zeigt nur an. |
| Schlüssel mit Status *geplant* | Sie haben noch keine Wirkung und werden nicht aufgelistet. |

## Sicherheit

- Nur Admins, nur in einer Browser-Sitzung; Zugriffstoken bekommen 403.
- Werte von Secrets werden nie zurückgegeben, geloggt oder im Verlauf gespeichert.
- Speichern, Neustart und Verbindungstests fragen noch einmal nach deinem Passwort, wenn deine Anmeldung länger als zehn Minuten her ist; die Antwort gilt zehn Minuten. Ein Konto ohne Passwort meldet sich stattdessen ab und wieder an.
- Änderungen brauchen wie alle anderen das CSRF-Token.

## Verbindungen testen

Oben auf der Seite: **GitHub testen** (werden Client-ID und -Secret angenommen?), **OpenID Connect testen** (antwortet der Anbieter mit seinem Discovery-Dokument?) und **Test-E-Mail senden** (an deine eigene Adresse). Getestet wird die laufende Konfiguration, nach Änderungen also erst neu starten. Für das Claude-Token gibt es keinen Test; das erste Review zeigt, ob es geht.
