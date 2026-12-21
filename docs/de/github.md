# GitHub-Verbindung

Verbinde ein oder mehrere GitHub-Konten, wähle, welche Repositories Quarterdeck verfolgt, und ordne sie deinen Projekten zu. Quarterdeck **liest** nur: die Repositories selbst sowie ihre Pull Requests und Issues. Webhooks folgen in einer späteren Version.

## 1. OAuth-App bei GitHub anlegen

Bei GitHub: *Settings → Developer settings → OAuth Apps → New OAuth App*.

| Feld | Wert |
| --- | --- |
| Homepage URL | dein `QD_PUBLIC_URL` |
| Authorization callback URL | `<API-Adresse>/v1/auth/github/callback` (dieselbe Adresse wie bei der GitHub-Anmeldung) |

Danach `GITHUB_CLIENT_ID` und `GITHUB_CLIENT_SECRET` setzen (siehe [Konfiguration](configuration.md)). Ohne sie erklärt die GitHub-Seite nur, was fehlt. Eine OAuth-App dient der Anmeldung und der GitHub-Verbindung zugleich.

## 2. Rechte

Quarterdeck fragt bei GitHub die Rechte aus `GITHUB_SCOPES` an. Standard ist `repo`; das verlangt GitHub, um auch **private** Repositories aufzulisten. Das Recht `repo` ist weit gefasst (es erlaubt auch Schreiben); in dieser Version liest Quarterdeck nur. Brauchst du nur öffentliche Repositories, setze `GITHUB_SCOPES=public_repo`.

Unterstützt ist `GITHUB_AUTH_MODE=oauth` (Standard). `app` (GitHub App) nimmt die Konfiguration an, zum Verbinden wird es aber noch nicht unterstützt.

## 3. Verbinden und Repositories wählen

Web-App: *Mehr → GitHub*.

1. **Mit GitHub verbinden.** GitHub fragt nach deiner Zustimmung und schickt dich zurück. Das Konto erscheint unter *Konten*.
2. **Repositories wählen.** Zeigt alle Repositories, die das Konto sehen kann (bis zu 1.000), gruppiert nach Konto oder Organisation. Mit Tippen filtern. Bis zu 50 auf einmal auswählen und bestätigen. Bereits ausgewählte sind markiert.
3. **Einem Projekt zuordnen.** Jedes ausgewählte Repository hat ein Projekt-Menü. Ein Repository gehört zu höchstens einem Projekt; ein Projekt kann mehrere Repositories haben. Wird ein Projekt gelöscht, werden nur die Zuordnungen gelöst.
4. **Entfernen.** *Entfernen* beendet das Verfolgen eines Repositories. *Trennen* löscht das gespeicherte Token und die über dieses Konto gewählten Repositories.

**Mehrere Konten** (zum Beispiel privat und eine Organisation): verbinde sie nacheinander. GitHub verbindet immer das Konto, das bei github.com gerade angemeldet ist; wechsle es dort zuerst. Verbindest du dasselbe Konto erneut, ersetzt das sein Token, statt einen zweiten Eintrag anzulegen.

## 4. Pull Requests und Issues

Web-App: *Mehr → Code* (`/github/activity`).

- **Aktualisieren.** *Aktualisieren* holt Pull Requests und Issues der ausgewählten Repositories von GitHub, ein Repository nach dem anderen. Nach dem Auswählen neuer Repositories passiert das automatisch.
- **Inkrementell.** Nach dem ersten Abruf wird nur geholt, was sich seit dem letzten Mal geändert hat (mit 5 Minuten Überlappung). Der erste Abruf kopiert pro Repository bis zu 500 zuletzt geänderte Pull Requests und 500 Issues; gibt es mehr, wird der Abruf als abgeschnitten markiert (`truncated`). Neuere Änderungen kommen immer zuerst.
- **Filtern.** Reiter *Pull Requests* / *Issues*, nach Repository und *Nur offene*.
- **Issue → Aufgabe.** *Als Aufgabe* legt aus einem Issue eine Aufgabe im Projekt seines Repositories an (das Repository zuerst einem Projekt zuordnen). Die Aufgabe verweist auf das Issue. Ein erneuter Klick legt keine zweite an.
- **Letzter Abruf.** Jedes Repository zeigt, wann es zuletzt geholt wurde. Ist ein Abruf fehlgeschlagen, steht dort der Grund; der nächste erfolgreiche löscht ihn. Meldungen enthalten nie das Token.
- **Noch nicht live.** Die Daten sind so aktuell wie der letzte Abruf. Webhooks und automatisches Aktualisieren folgen in einer späteren Version.

Pull Requests sind *offen*, *geschlossen* oder *gemergt*; Entwürfe sind markiert. Issues enthalten keine Pull Requests.

## Was gespeichert wird, und wo

- Das Token wird vor dem Speichern mit `ENCRYPTION_KEY` verschlüsselt (AES-256-GCM). Es wird nie von der API zurückgegeben, nie in der Web-App gezeigt und nie ins Log geschrieben.
- Entschlüsselt wird es nur für den Moment einer Anfrage an GitHub.
- *Trennen* löscht es. Willst du die Berechtigung auch bei GitHub entziehen, entferne die App unter *GitHub → Settings → Applications*.
- Je Repository speichert Quarterdeck Name, Besitzer, Sichtbarkeit (privat oder öffentlich), Archiv-Kennzeichen und Standard-Branch sowie deine Projektzuordnung.
- Je Pull Request und Issue: Nummer, Titel, Autorenname, Status, Branch-Namen (Pull Requests), Labels, Namen der Zugewiesenen, Link und Daten. **Nicht** gespeichert: Beschreibungen, Kommentare, Diffs oder Code. Wird ein Repository entfernt oder das Konto getrennt, werden die kopierten Pull Requests und Issues gelöscht.

## GitHub Enterprise Server

Setze `GITHUB_URL` (Webadresse) und `GITHUB_API_URL` (meist `<Adresse>/api/v3`). Anmeldung und GitHub-Verbindung nutzen beide.

## Wenn etwas schiefgeht

| Meldung | Bedeutung |
| --- | --- |
| GitHub rejected the token, connect the account again | Das Token wurde widerrufen oder ist ungültig. Noch einmal *Mit GitHub verbinden*. |
| The GitHub token has expired | GitHub hat Quarterdeck das Ablaufdatum des Tokens genannt (typisch bei GitHub Apps). Neu verbinden. |
| GitHub refused the request (rate limit reached) | Kurz warten und erneut versuchen. |
| the repository no longer exists or this account lost access to it | Umbenannt, gelöscht oder Zugriff verloren. Entfernen oder unter dem neuen Namen erneut auswählen. |
| GitHub could not be reached | Netzwerkproblem oder falsche `GITHUB_API_URL`. |
| state mismatch | Die Anmeldung dauerte länger als 10 Minuten oder wurde in einem anderen Browser gestartet. Neu beginnen. |

Die Meldungen der API sind englisch.

## API

Siehe [HTTP-API](api.md), Abschnitt GitHub.
