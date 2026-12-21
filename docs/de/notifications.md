# Benachrichtigungen

Quarterdeck meldet dir, was in deinen Repositories passiert: in der App (Posteingang) und, wenn du willst, per E-Mail.

## Worüber du benachrichtigt wirst

| Kategorie | Wann |
| --- | --- |
| Neuer Pull Request | Jemand anderes eröffnet einen Pull Request in einem Repository, das du verfolgst. Eigene Pull Requests melden sich nicht. |
| Dir zugewiesen | Ein Issue oder Pull Request wird deinem verbundenen GitHub-Konto zugewiesen. Ist ein Pull Request neu und dir zugewiesen, bekommst du nur diese Meldung. |
| Problem mit einem Repository | Ein verfolgtes Repository wurde bei GitHub gelöscht. |

Benachrichtigungen kommen aus **Webhooks** von GitHub (siehe [GitHub-Verbindung](github.md), Abschnitt 5). Ohne Webhook wird nichts gemeldet; ein manuelles Aktualisieren erzeugt nie Benachrichtigungen, der erste Abruf überflutet dich also nicht. Jedes Ereignis meldet sich nur einmal, auch wenn GitHub es zweimal zustellt.

## Wohin sie gehen

*Mehr → Benachrichtigungen* zeigt den Posteingang und einen Schalter je Kategorie und Kanal:

- **In der App:** standardmäßig an. Ein Punkt an *Mehr* zeigt Ungelesenes. Jeder Eintrag lässt sich öffnen (der Link führt zu GitHub) und als gelesen markieren; *Alle gelesen* löscht den Punkt.
- **Per E-Mail:** standardmäßig aus. Je Kategorie einschaltbar. Braucht einen funktionierenden Mail-Treiber (unten). Die E-Mail geht an die Adresse, mit der du dich angemeldet hast.

Eine Kategorie, die in beiden Kanälen aus ist, erzeugt gar nichts.

## E-Mail einrichten

In der Konfiguration der Instanz setzen (siehe [Konfiguration](configuration.md)):

| `MAIL_DRIVER` | Braucht | Hinweise |
| --- | --- | --- |
| `log` (Standard) | nichts | Es wird nichts versendet. Das Log vermerkt nur, dass eine Mail rausgegangen wäre, ohne Adresse und Text. Das Versandprotokoll zeigt diese als *nicht gesendet*. |
| `smtp` | `SMTP_URL`, z. B. `smtps://user:pass@smtp.example.org:465` | Jeder SMTP-Server. Zeitlimits: 8 bis 10 Sekunden. |
| `resend` | `MAIL_API_KEY` | [Resend](https://resend.com) |
| `postmark` | `MAIL_API_KEY` (Server-Token) | [Postmark](https://postmarkapp.com) |

Dazu `MAIL_FROM` (Absender, z. B. `Quarterdeck <qd@example.org>`; die Domain muss bei deinem Anbieter erlaubt sein) und `NOTIFICATION_LANGUAGE` (`de` Standard oder `en`; Sprache der Benachrichtigungen und E-Mails der ganzen Instanz).

*Testmail an mich* auf der Benachrichtigungsseite schickt eine Nachricht an deine eigene Adresse und nennt bei einem Fehler den Grund.

## Versandprotokoll

Das *Versandprotokoll* auf der Benachrichtigungsseite listet die letzten Mail-Versuche: *gesendet*, *fehlgeschlagen* (mit kurzem Grund, etwa „the mail server could not be reached“) oder *nicht gesendet* (Treiber `log`). Adressen und Nachrichtentexte werden nicht gespeichert. Eine fehlgeschlagene E-Mail wird **noch nicht wiederholt**; die Benachrichtigung bleibt im Posteingang.

Der Versand passiert, während der Webhook von GitHub beantwortet wird, mit kurzen Zeitlimits. Hintergrund-Jobs und Wiederholungen folgen in einer späteren Version.

## Datenschutz und Sicherheit

- E-Mails enthalten den Titel des Pull Requests oder Issues und den Repository-Namen. Ist das deinem Mail-Anbieter zu viel, lass E-Mail aus.
- Texte von GitHub werden in HTML-Mails maskiert; verwendet werden nur `http`- und `https`-Links.
- `SMTP_URL` und `MAIL_API_KEY` sind Geheimnisse: Sie erscheinen nie in der App, in der API oder im Log.
