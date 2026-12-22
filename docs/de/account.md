# Dein Konto

Alles rund um das eigene Konto liegt unter **Mehr → Konto**.

## Profil

- **Name** und **Zeitzone** (ein IANA-Name wie `Europe/Berlin`; der tägliche Digest und Fälligkeiten nutzen sie).
- **E-Mail-Adresse.** Eine Änderung verlangt das aktuelle Passwort. Konten ohne Passwort bekommen ihre Adresse vom Anmelde-Anbieter und können sie hier nicht ändern.
- **Sprache** wird unter **Mehr → Sprache** gewählt und im Konto gespeichert, gilt also nach der Anmeldung auf jedem Gerät. Siehe [Sprache](language.md).

## Passwort

Zum Ändern braucht es das aktuelle Passwort und mindestens 12 Zeichen. Alle anderen Geräte werden abgemeldet und alle Zugriffstoken widerrufen. Falsche aktuelle Passwörter zählen auf das Limit für fehlgeschlagene Anmeldungen (`LOGIN_MAX_FAILURES`).

## Passwort vergessen

**Anmelden → Passwort vergessen?** Der Link funktioniert einmal und 30 Minuten lang. Ein neues Passwort beendet alle Sitzungen und widerruft alle Zugriffstoken. Es bestätigt auch die Adresse: Hatte das vorher niemand getan, werden zusätzlich verknüpfte Anmelde-Anbieter und Push-Geräte entfernt, denn dann könnte jemand anderes das Konto angelegt haben. Die Antwort ist gleich, ob es zur Adresse ein Konto gibt oder nicht.

Wie der Link zu dir kommt, hängt von der Instanz ab:

- Mit eingerichteter E-Mail (`MAIL_DRIVER` `smtp`, `resend` oder `postmark`) wird er an deine Adresse geschickt.
- Mit `MAIL_DRIVER=log` wird nichts verschickt. Wer die Instanz betreibt, erzeugt den Link mit `qd user reset-link <E-Mail>` und gibt ihn dir. Der Befehl braucht dieselbe Konfiguration wie der Server (`quarterdeck.env`), unter Docker: `docker compose run --rm quarterdeck qd user reset-link <E-Mail>`.

Ein Konto, das nur GitHub oder OpenID Connect nutzt, kann so ebenfalls ein Passwort setzen, wenn `local` in `AUTH_METHODS` steht.

## Angemeldete Geräte

Die Liste zeigt jede Sitzung mit Browser und Anmeldezeit. **Abmelden** beendet eine davon.

## Konto löschen

E-Mail-Adresse eingeben und, falls das Konto eines hat, das Passwort. Das Konto und alles, was dazu gehört (Projekte, Aufgaben, Notizen, Skills, Verbindungen, Tokens), wird sofort aus der Datenbank entfernt. Früher erstellte Sicherungen und Exportdateien bleiben unberührt. Der einzige Administrator einer Instanz kann sein Konto nicht löschen.

## API

| Endpunkt | Macht |
| --- | --- |
| `GET /api/v1/me` | Profil |
| `PATCH /api/v1/me` | `name`, `email` (mit `currentPassword`), `timezone`, `language` (`en`, `de`, `null`) |
| `POST /api/v1/me/confirm` | `password`; nötig für Einstellungen und neue Zugriffstoken, wenn die Anmeldung länger als zehn Minuten her ist |
| `POST /api/v1/me/password` | `currentPassword`, `password` |
| `GET /api/v1/me/sessions`, `DELETE /api/v1/me/sessions/:id` | Sitzungen |
| `DELETE /api/v1/me` | `email`, `password` |
| `POST /api/v1/auth/password-reset` | `email`; immer `202` |
| `POST /api/v1/auth/password-reset/confirm` | `token`, `password` |

Zugriffstoken dürfen das Profil lesen; Ändern oder Löschen des Kontos braucht eine Browser-Sitzung.
