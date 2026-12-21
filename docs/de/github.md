# GitHub-Verbindung

Verbinde ein oder mehrere GitHub-Konten, wähle, welche Repositories Quarterdeck verfolgt, und ordne sie deinen Projekten zu. In dieser Version **liest** Quarterdeck nur Namen und Einstellungen der Repositories. Pull Requests, Issues und Webhooks folgen in späteren Versionen.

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

## Was gespeichert wird, und wo

- Das Token wird vor dem Speichern mit `ENCRYPTION_KEY` verschlüsselt (AES-256-GCM). Es wird nie von der API zurückgegeben, nie in der Web-App gezeigt und nie ins Log geschrieben.
- Entschlüsselt wird es nur für den Moment einer Anfrage an GitHub.
- *Trennen* löscht es. Willst du die Berechtigung auch bei GitHub entziehen, entferne die App unter *GitHub → Settings → Applications*.
- Je Repository speichert Quarterdeck Name, Besitzer, Sichtbarkeit (privat oder öffentlich), Archiv-Kennzeichen und Standard-Branch sowie deine Projektzuordnung.

## GitHub Enterprise Server

Setze `GITHUB_URL` (Webadresse) und `GITHUB_API_URL` (meist `<Adresse>/api/v3`). Anmeldung und GitHub-Verbindung nutzen beide.

## Wenn etwas schiefgeht

| Meldung | Bedeutung |
| --- | --- |
| GitHub rejected the token, connect the account again | Das Token wurde widerrufen oder ist ungültig. Noch einmal *Mit GitHub verbinden*. |
| The GitHub token has expired | GitHub hat Quarterdeck das Ablaufdatum des Tokens genannt (typisch bei GitHub Apps). Neu verbinden. |
| GitHub refused the request (rate limit reached) | Kurz warten und erneut versuchen. |
| GitHub could not be reached | Netzwerkproblem oder falsche `GITHUB_API_URL`. |
| state mismatch | Die Anmeldung dauerte länger als 10 Minuten oder wurde in einem anderen Browser gestartet. Neu beginnen. |

Die Meldungen der API sind englisch.

## API

Siehe [HTTP-API](api.md), Abschnitt GitHub.
