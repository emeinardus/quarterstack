# Benachrichtigungen

Quarterstack meldet dir, was in deinen Repositories passiert: in der App (Posteingang) und, wenn du willst, per E-Mail.

## Worüber du benachrichtigt wirst

| Kategorie | Wann |
| --- | --- |
| Neuer Pull Request | Jemand anderes eröffnet einen Pull Request in einem Repository, das du verfolgst. Eigene Pull Requests melden sich nicht. |
| Dir zugewiesen | Ein Issue oder Pull Request wird deinem verbundenen GitHub-Konto zugewiesen. Ist ein Pull Request neu und dir zugewiesen, bekommst du nur diese Meldung. |
| Problem mit einem Repository | Ein verfolgtes Repository wurde bei GitHub gelöscht. |
| Tagesüberblick | Deine eigene Zusammenfassung zur eingestellten Uhrzeit, siehe [Tagesüberblick](#tagesüberblick). |

Benachrichtigungen zu Repositories kommen aus **Webhooks** von GitHub (siehe [GitHub-Verbindung](github.md), Abschnitt 5). Ohne Webhook wird nichts gemeldet; ein manuelles Aktualisieren erzeugt nie Benachrichtigungen, der erste Abruf überflutet dich also nicht. Jedes Ereignis meldet sich nur einmal, auch wenn GitHub es zweimal zustellt.

## Wohin sie gehen

*Mehr → Benachrichtigungen* zeigt den Posteingang und einen Schalter je Kategorie und Kanal:

- **In der App:** standardmäßig an. Ein Punkt an *Mehr* zeigt Ungelesenes. Jeder Eintrag lässt sich öffnen (der Link führt zu GitHub) und als gelesen markieren; *Alle gelesen* löscht den Punkt.
- **Per E-Mail:** standardmäßig aus. Je Kategorie einschaltbar. Braucht einen funktionierenden Mail-Treiber (unten). Die E-Mail geht an die Adresse, mit der du dich angemeldet hast.
- **Als Push:** standardmäßig aus; erscheint nur, wenn die Instanz Push eingeschaltet hat. Erreicht deine Browser und Handys, auch wenn die App zu ist. Siehe [Push-Nachrichten](push.md).

Eine Kategorie, die in allen Kanälen aus ist, erzeugt gar nichts.

## E-Mail einrichten

In der Konfiguration der Instanz setzen (siehe [Konfiguration](configuration.md)):

| `MAIL_DRIVER` | Braucht | Hinweise |
| --- | --- | --- |
| `log` (Standard) | nichts | Es wird nichts versendet. Das Log vermerkt nur, dass eine Mail rausgegangen wäre, ohne Adresse und Text. Das Versandprotokoll zeigt diese als *nicht gesendet*. |
| `smtp` | `SMTP_URL`, z. B. `smtps://user:pass@smtp.example.org:465` | Jeder SMTP-Server. Zeitlimits: 8 bis 10 Sekunden. |
| `resend` | `MAIL_API_KEY` | [Resend](https://resend.com) |
| `postmark` | `MAIL_API_KEY` (Server-Token) | [Postmark](https://postmarkapp.com) |

Dazu `MAIL_FROM` (Absender, z. B. `Quarterstack <qs@example.org>`; die Domain muss bei deinem Anbieter erlaubt sein) und `NOTIFICATION_LANGUAGE` (`en` Standard oder `de`; Sprache der Benachrichtigungen und E-Mails für alle, die im Konto keine gewählt haben).

*Testmail an mich* auf der Benachrichtigungsseite schickt eine Nachricht an deine eigene Adresse und nennt bei einem Fehler den Grund.

## Tagesüberblick

Einmal am Tag kann Quarterstack dir eine Zusammenfassung schicken: überfällige Aufgaben, heute fällige Aufgaben, dir zugewiesene Issues und Pull Requests, offene Pull Requests anderer und wie viele Pull Requests gestern gemergt wurden. Alles stammt aus dem, was Quarterstack schon gespeichert hat; beim Erstellen wird nichts bei GitHub abgefragt. Abschnitte ohne Einträge entfallen, und gibt es gar nichts zu melden, wird nichts gesendet.

Einrichten unter *Mehr → Benachrichtigungen → Tagesüberblick*:

| Einstellung | Bedeutung |
| --- | --- |
| Tagesüberblick schicken | Aus, bis du ihn einschaltest. |
| Uhrzeit | Ortszeit, zum Beispiel 07:30. |
| Zeitzone | Ein IANA-Name wie `Europe/Berlin`. Die Schaltfläche daneben übernimmt die Zeitzone deines Geräts. Sommer- und Winterzeit werden beachtet. |
| Wochentage | Montag bis Sonntag; mindestens einer. |
| Vorschau | Zeigt, was der Tagesüberblick jetzt sagen würde. Es wird nichts gesendet. |

Wohin er geht (Posteingang, E-Mail, beides), stellst du wie bei jeder anderen Benachrichtigung in der Zeile *Tagesüberblick* unter *Wohin?* ein. Der Posteingang ist an, E-Mail aus, bis du sie einschaltest.

**Genau einmal pro Tag.** Eine Person bekommt höchstens einen Tagesüberblick pro Ortstag, auch wenn mehrere Server oder ein Cron und der Server gleichzeitig prüfen. Er kommt zur eingestellten Zeit oder in den Minuten danach. War der Server nicht erreichbar, wird er bis zu drei Stunden nach der Uhrzeit nachgeholt; danach entfällt der Tag, denn eine Morgenübersicht am Abend hilft niemandem. Scheitert das Erstellen, versucht es die nächste Minute innerhalb dieses Fensters erneut.

### Was ihn auslöst

Jemand muss jede Minute fragen, ob ein Tagesüberblick fällig ist:

| Aufbau | Was zu tun ist |
| --- | --- |
| Server, Docker, VPS (Standard) | `SCHEDULER=internal`: der Server prüft jede Minute selbst. Nichts weiter nötig. |
| Serverless-Plattform, mehrere Server | `SCHEDULER=off` und ein `CRON_SECRET` (mindestens 24 Zeichen) setzen. Ein Cron-Dienst ruft jede Minute `POST` oder `GET /api/v1/internal/digest/run` mit dem Header `Authorization: Bearer <CRON_SECRET>` auf. Die Antwort ist `{checked, due, notified, empty, failed}`. |

Ohne `CRON_SECRET` antwortet der Endpunkt mit `404`, bei falschem mit `401`. Das Geheimnis wird zeitkonstant verglichen und erscheint nie in der App oder im Log. Bei Vercel schickt ein Cron-Job mit dem Pfad `/api/v1/internal/digest/run` das Geheimnis selbst mit, wenn `CRON_SECRET` als Umgebungsvariable gesetzt ist; der kostenlose Vercel-Tarif erlaubt aber nur einen Lauf pro Tag, für minutengenaue Zeiten brauchst du also einen Tarif mit Minuten-Crons oder einen anderen Cron-Dienst.

Die Benachrichtigungsseite warnt, wenn auf deinem Server nichts den Tagesüberblick auslöst.

### Datenschutz

Der Tagesüberblick enthält Aufgabentitel sowie Titel und Repository-Namen von Pull Requests und Issues. Schickst du ihn per E-Mail, läuft dieser Text über deinen Mail-Anbieter (siehe [Benachrichtigungen](notifications.md)). Lass E-Mail für den Tagesüberblick aus, wenn dir das zu viel ist.

## Versandprotokoll

Das *Versandprotokoll* auf der Benachrichtigungsseite listet die letzten Mail-Versuche: *gesendet*, *fehlgeschlagen* (mit kurzem Grund, etwa „the mail server could not be reached“) oder *nicht gesendet* (Treiber `log`). Adressen und Nachrichtentexte werden nicht gespeichert. Eine fehlgeschlagene E-Mail wird **noch nicht wiederholt**; die Benachrichtigung bleibt im Posteingang.

Der Versand passiert, während der Webhook von GitHub beantwortet wird, mit kurzen Zeitlimits. Hintergrund-Jobs und Wiederholungen folgen in einer späteren Version.

## Datenschutz und Sicherheit

- E-Mails enthalten den Titel des Pull Requests oder Issues und den Repository-Namen. Ist das deinem Mail-Anbieter zu viel, lass E-Mail aus.
- Texte von GitHub werden in HTML-Mails maskiert; verwendet werden nur `http`- und `https`-Links.
- `SMTP_URL` und `MAIL_API_KEY` sind Geheimnisse: Sie erscheinen nie in der App, in der API oder im Log.
