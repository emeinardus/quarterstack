# GitHub-Verbindung

Verbinde ein oder mehrere GitHub-Konten, wähle, welche Repositories Quarterstack verfolgt, und ordne sie deinen Projekten zu. Quarterstack **liest** die Repositories selbst sowie ihre Pull Requests und Issues. Geschrieben wird nur, wenn du ein Release anlegst (siehe [Releases](releases.md)) eine Review postest (siehe [Claude-Reviews](reviews.md)) oder einen [Skill](skills.md) änderst, und dann nur in das Repository, das du für Skills gewählt hast.

## 1. OAuth-App bei GitHub anlegen

Bei GitHub: *Settings → Developer settings → OAuth Apps → New OAuth App*.

| Feld | Wert |
| --- | --- |
| Homepage URL | dein `QS_PUBLIC_URL` |
| Callback URL (Redirect URI) | `<API-Adresse>/v1/auth/github/callback` (dieselbe Adresse wie bei der GitHub-Anmeldung) |

Am schnellsten: Ein Admin öffnet die Seite **GitHub**. Sie zeigt die Werte, die bei GitHub einzutragen sind, nimmt Client-ID und Secret entgegen, speichert sie und startet den Server neu. Oder setze `GITHUB_CLIENT_ID` und `GITHUB_CLIENT_SECRET` selbst (siehe [Konfiguration](configuration.md)). Ohne sie lässt sich nichts verbinden. Eine OAuth-App dient der Anmeldung und der GitHub-Verbindung zugleich.

## 2. Rechte

Quarterstack fragt bei GitHub die Rechte aus `GITHUB_SCOPES` an. Standard ist `repo`; das verlangt GitHub, um auch **private** Repositories aufzulisten. Das Recht `repo` ist weit gefasst (es erlaubt auch Schreiben); Quarterstack liest nur, außer bei Releases, Reviews und deinem Skills-Repository (siehe [Releases](releases.md), [Claude-Reviews](reviews.md), [Skills](skills.md)). Brauchst du nur öffentliche Repositories, setze `GITHUB_SCOPES=public_repo`.

`GITHUB_AUTH_MODE=oauth` (Standard) nutzt die OAuth-App von oben.

### Alternative: eine GitHub App

Die GitHub App ist die engere Wahl: Du legst je Konto fest, welche Repositories sie sieht, ihre Rechte sind feingranular, und ihre Token gelten 8 Stunden (Quarterstack erneuert sie selbst, solange höchstens 6 Monate nichts passiert). Anlegen unter *Settings → Developer settings → GitHub Apps → New GitHub App*:

| Feld | Wert |
| --- | --- |
| Homepage URL | deine `QS_PUBLIC_URL` |
| Callback URL | `<API-Adresse>/v1/auth/github/callback` |
| Expire user authorization tokens | an (Standard) |
| Webhook | optional: URL `<API-Adresse>/v1/webhooks/github`, Secret = `GITHUB_WEBHOOK_SECRET`; sonst *Active* abwählen |
| Repository permissions | *Metadata*: read, *Issues*: read, *Pull requests*: read and write (für Reviews), *Contents*: read and write (für Releases und [Skills](skills.md); ohne sie reicht read), *Administration*: read and write (nur um von Quarterstack aus ein Skills-Repository anzulegen) |
| Account permissions | *Email addresses*: read (nur für die Anmeldung mit GitHub) |
| Events (mit Webhook) | Issues, Pull request, Repository |

Dann `GITHUB_AUTH_MODE=app`, `GITHUB_CLIENT_ID` (die *Client ID* der App, nicht die App ID), `GITHUB_CLIENT_SECRET` und optional `GITHUB_APP_SLUG` (aus `github.com/apps/<name>`) setzen. **Installiere die App** auf deinem Konto oder deiner Organisation und wähle die Repositories; nur diese erscheinen in Quarterstack. Mit dem Kurznamen verlinkt die GitHub-Seite zur Installation. Ein Private Key wird nicht gebraucht. Nach dem Wechsel von der OAuth-App die Konten neu verbinden.

Dieser Modus ist gegen eine GitHub-Attrappe getestet, noch nicht gegen eine echte GitHub App.

## 3. Verbinden und Repositories wählen

Web-App: *Mehr → GitHub*.

1. **Mit GitHub verbinden.** GitHub fragt nach deiner Zustimmung und schickt dich zurück. Das Konto erscheint unter *Konten*.
2. **Repositories wählen.** Zeigt alle Repositories, die das Konto sehen kann (bis zu 1.000), gruppiert nach Konto oder Organisation. Mit Tippen filtern. Bis zu 50 auf einmal auswählen und bestätigen. Bereits ausgewählte sind markiert. **Auch gleich je ein Projekt anlegen** macht aus jedem neuen Repository ein Projekt, im Bereich deiner Wahl; ein Bereich, der heißt wie die GitHub-Organisation, wird vorgeschlagen. Gibt es in dem Bereich schon ein Projekt mit dem Namen und ohne Repository, wird dieses genommen statt ein zweites angelegt.
3. **Einem Projekt zuordnen.** Jedes ausgewählte Repository hat ein Projekt-Menü, mit dem Bereich hinter jedem Projekt; der letzte Eintrag legt ein neues Projekt mit dem Namen des Repositories an. Ein Repository gehört zu höchstens einem Projekt; ein Projekt kann mehrere Repositories haben. Wird ein Projekt gelöscht, werden nur die Zuordnungen gelöst.
4. **Entfernen.** *Entfernen* beendet das Verfolgen eines Repositories. *Trennen* löscht das gespeicherte Token und die über dieses Konto gewählten Repositories.

**Mehrere Konten** (zum Beispiel privat und eine Organisation): verbinde sie nacheinander. GitHub verbindet immer das Konto, das bei github.com gerade angemeldet ist; wechsle es dort zuerst. Verbindest du dasselbe Konto erneut, ersetzt das sein Token, statt einen zweiten Eintrag anzulegen.

## 4. Pull Requests und Issues

Web-App: *Mehr → Code* (`/github/activity`).

- **Aktualisieren.** *Aktualisieren* holt Pull Requests und Issues der ausgewählten Repositories von GitHub, ein Repository nach dem anderen. Nach dem Auswählen neuer Repositories passiert das automatisch.
- **Von selbst.** Beim Öffnen von *Heute*, der GitHub-Seite oder der Aktivitätsseite werden Repositories geholt, die älter als 10 Minuten sind (höchstens die 20 ältesten auf einmal). Solange niemand hinschaut, wird nichts geholt; für Live-Änderungen dienen Webhooks.
- **Inkrementell.** Nach dem ersten Abruf wird nur geholt, was sich seit dem letzten Mal geändert hat (mit 5 Minuten Überlappung). Der erste Abruf kopiert pro Repository bis zu 500 zuletzt geänderte Pull Requests und 500 Issues; gibt es mehr, wird der Abruf als abgeschnitten markiert (`truncated`). Neuere Änderungen kommen immer zuerst.
- **Filtern.** Reiter *Pull Requests* / *Issues*, nach Repository und *Nur offene*.
- **Issue → Aufgabe.** *Als Aufgabe* legt aus einem Issue eine Aufgabe im Projekt seines Repositories an (das Repository zuerst einem Projekt zuordnen). Die Aufgabe verweist auf das Issue. Ein erneuter Klick legt keine zweite an.
- **Letzter Abruf.** Jedes Repository zeigt, wann es zuletzt geholt wurde. Ist ein Abruf fehlgeschlagen, steht dort der Grund; der nächste erfolgreiche löscht ihn. Meldungen enthalten nie das Token.
- **Live-Updates** brauchen einen Webhook (Abschnitt 5); das Aktualisieren im Hintergrund ohne Webhook folgt in einer späteren Version.

Pull Requests sind *offen*, *geschlossen* oder *gemergt*; Entwürfe sind markiert. Issues enthalten keine Pull Requests.

## 5. Live-Updates mit Webhooks (optional)

Ohne Webhook sind die Daten so aktuell wie der letzte Abruf. Mit Webhook schickt GitHub jede Änderung sofort an Quarterstack.

1. `GITHUB_WEBHOOK_SECRET` muss gesetzt sein (die Einrichtung erzeugt ihn). Ohne ihn werden Webhooks mit `404` abgelehnt.
2. Bei GitHub: *Repository → Settings → Webhooks → Add webhook*, oder für eine ganze Organisation unter *Organization → Settings → Webhooks*.

| Feld | Wert |
| --- | --- |
| Payload URL | `<API-Adresse>/v1/webhooks/github` (steht auch in der Web-App unter *Mehr → GitHub → Live-Updates*) |
| Content type | `application/json` |
| Secret | der Wert von `GITHUB_WEBHOOK_SECRET`: Er steht in `quarterstack.env` oder in den Variablen deiner Plattform. Die Web-App zeigt ein gespeichertes Secret nie; dort kann ein Admin *Neues Secret erzeugen* drücken: Das fragt nach dem Passwort, zeigt den neuen Wert einmal und gilt nach einem Neustart. Bereits eingerichtete Webhooks brauchen dann auch den neuen. |
| Events | *Let me select individual events*: **Issues**, **Pull requests**, **Repositories** |

3. GitHub schickt ein *ping*; unter *Recent deliveries* bei GitHub sollte ein grüner Haken stehen.

Was passiert:

- Pull Requests und Issues jedes verfolgten Repositories werden aktualisiert, für alle auf dieser Instanz, die es verfolgen. Bei einem privaten Repository wird GitHub höchstens alle sechs Stunden gefragt, ob die Person es noch sehen darf; wer den Zugriff verloren hat, bekommt keine Updates mehr, und am Repository steht der Grund. Das Repository zeigt dann *live* mit der Zeit des letzten Webhooks.
- Eine verspätet eintreffende Lieferung mit älteren Daten überschreibt nie neuere. (GitHubs Zeitstempel sind sekundengenau; zwei Änderungen in derselben Sekunde können in beliebiger Reihenfolge ankommen.)
- Wird ein Repository umbenannt, übertragen, archiviert, privat oder öffentlich gemacht, zieht der Eintrag mit. Wird es gelöscht, erscheint ein Hinweis am Repository; die Daten bleiben, bis du es entfernst. Aufgaben, die aus einem Issue entstanden sind, behalten den alten Repository-Namen: *Als Aufgabe* zum selben Issue legt nach einer Umbenennung eine neue Aufgabe an.
- Andere Ereignisse werden angenommen und ignoriert.

Die Adresse muss aus dem Internet erreichbar sein. Bei einer lokalen Installation nimm einen Tunnel oder lass Webhooks aus und aktualisiere von Hand.

**Sicherheit.** Quarterstack prüft GitHubs Signatur (HMAC-SHA256 über den genauen Inhalt der Anfrage) mit `GITHUB_WEBHOOK_SECRET`, bevor es irgendetwas anderes liest. Fehlende oder falsche Signatur wird mit `401` beantwortet, gespeichert wird nichts. Inhalte über 1 MB werden abgelehnt.

**Benachrichtigungen.** Mit eingerichtetem Webhook kann Quarterstack dich auch benachrichtigen: siehe [Benachrichtigungen](notifications.md).

## Was gespeichert wird, und wo

- Das Token wird vor dem Speichern mit `ENCRYPTION_KEY` verschlüsselt (AES-256-GCM). Es wird nie von der API zurückgegeben, nie in der Web-App gezeigt und nie ins Log geschrieben.
- Entschlüsselt wird es nur für den Moment einer Anfrage an GitHub.
- *Trennen* löscht es. Willst du die Berechtigung auch bei GitHub entziehen, entferne die App unter *GitHub → Settings → Applications*.
- Je Repository speichert Quarterstack Name, Besitzer, Sichtbarkeit (privat oder öffentlich), Archiv-Kennzeichen und Standard-Branch sowie deine Projektzuordnung.
- Je Pull Request und Issue: Nummer, Titel, Autorenname, Status, Branch-Namen (Pull Requests), Labels, Namen der Zugewiesenen, Link und Daten. **Nicht** gespeichert: Beschreibungen, Kommentare, Diffs oder Code. Wird ein Repository entfernt oder das Konto getrennt, werden die kopierten Pull Requests und Issues gelöscht.

## GitHub Enterprise Server

Setze `GITHUB_URL` (Webadresse) und `GITHUB_API_URL` (meist `<Adresse>/api/v3`). Anmeldung und GitHub-Verbindung nutzen beide.

## Wenn etwas schiefgeht

| Meldung | Bedeutung |
| --- | --- |
| GitHub rejected the token, connect the account again | Das Token wurde widerrufen oder ist ungültig. Noch einmal *Mit GitHub verbinden*. |
| The GitHub token has expired | GitHub hat Quarterstack das Ablaufdatum des Tokens genannt (typisch bei GitHub Apps). Neu verbinden. |
| GitHub refused the request (rate limit reached) | Kurz warten und erneut versuchen. |
| the repository no longer exists or this account lost access to it | Umbenannt, gelöscht oder Zugriff verloren. Entfernen oder unter dem neuen Namen erneut auswählen. |
| the webhook signature does not match | Das Secret bei GitHub weicht von `GITHUB_WEBHOOK_SECRET` ab, oder etwas zwischen GitHub und Quarterstack verändert den Inhalt. Secret prüfen; Content type auf `application/json` stellen. |
| GitHub webhooks are not switched on | `GITHUB_WEBHOOK_SECRET` fehlt in der Konfiguration der Instanz. |
| GitHub could not be reached | Netzwerkproblem oder falsche `GITHUB_API_URL`. |
| state mismatch | Die Anmeldung dauerte länger als 10 Minuten oder wurde in einem anderen Browser gestartet. Neu beginnen. |

Die Meldungen der API sind englisch.

## API

Siehe [HTTP-API](api.md), Abschnitt GitHub.
