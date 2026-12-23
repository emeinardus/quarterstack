# Anmeldung

`AUTH_METHODS` wählt eine beliebige Kombination dieser Methoden. Jede Methode endet in derselben Quarterstack-Sitzung; der Rest der App merkt nicht, wie sich jemand angemeldet hat.

| Methode | Wert | Braucht |
| --- | --- | --- |
| E-Mail und Passwort | `local` | nichts Externes |
| OpenID Connect | `oidc` | `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` |
| GitHub | `github` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |

## Wer ein Konto anlegen darf

`SIGNUP_MODE` gilt für alle Methoden:

- `first-user` (Standard): Nur das allererste Konto kann angelegt werden; es wird Admin.
- `open`: Jeder kann ein Konto anlegen.
- `closed`: Niemand; bestehende Konten können sich weiter anmelden.

### Das erste Konto

Das erste Konto wird Admin und braucht deshalb den **Setup-Code**. Der Server schreibt ihn bei jedem Start ins Log, solange es kein Konto gibt; `qs user first-code` gibt ihn ebenfalls aus (praktisch auf Serverless-Plattformen, mit derselben Konfiguration). Nach dem Assistenten im Browser ist er schon eingetragen. Er gilt für jede Anmeldemethode, bei `open` genauso wie bei `first-user`. Der Code wird aus `SESSION_SECRET` abgeleitet: Alle Serverprozesse kennen denselben, und er ändert sich mit diesem Schlüssel.

## E-Mail und Passwort

Passwörter brauchen mindestens 12 Zeichen und werden als Argon2id-Hash gespeichert (19 MiB Speicher, 2 Durchläufe). Unbekannte E-Mail und falsches Passwort ergeben dieselbe Antwort.

## OpenID Connect

Funktioniert mit jedem standardkonformen Anbieter, zum Beispiel Keycloak, Authentik, Auth0, Microsoft Entra, Google oder Supabase Auth (OAuth-2.1-Server). Schritte:

1. Beim Anbieter eine Anwendung registrieren (vertraulicher Client, Authorization-Code-Flow).
2. Redirect-URI: `<API-Adresse>/v1/auth/oidc/callback`, z. B. `https://qs.example.org/api/v1/auth/oidc/callback`.
3. `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` setzen, optional `OIDC_DISPLAY_NAME` und `OIDC_SCOPES`.
4. `oidc` zu `AUTH_METHODS` hinzufügen.

Ein Aussteller mit `http://` geht auch, zum Beispiel ein Anbieter im selben privaten Netz; das Client-Secret wird dann unverschlüsselt übertragen.

Quarterstack nutzt Discovery, PKCE (S256) und prüft das ID-Token (openid-client).

## GitHub

Nutzt dieselbe GitHub-App wie die GitHub-Anbindung. Callback-URL bei GitHub: `<API-Adresse>/v1/auth/github/callback`. Quarterstack liest die primäre, bestätigte E-Mail (`read:user user:email`). Konten verbinden und Repositories wählen steht unter [GitHub-Verbindung](github.md).

## Konten verknüpfen

Bei der Anmeldung über einen Anbieter gilt:

1. Eine bekannte Anbieter-Identität meldet sich in ihrem Konto an.
2. Sonst wird ein Konto mit derselben E-Mail verknüpft, wenn die Adresse **auf beiden Seiten bestätigt** ist: beim Anbieter und auf dieser Instanz. Sonst könnte jemand deine Adresse zuerst registrieren und auf deine Anmeldung warten.
   Bestätigt ist eine Adresse hier nach einer bestätigten externen Anmeldung oder nach dem Zurücksetzen des Passworts über einen zugesandten Link (oder `qs user reset-link`) und beim ersten Konto. Eine Änderung der Adresse hebt das auf. Kommt die Meldung, dass niemand sie bestätigt hat, nutze einmal *Passwort vergessen* und melde dich dann wieder über den Anbieter an.
3. Sonst entsteht ein neues Konto, wenn `SIGNUP_MODE` es erlaubt.

## Sitzungen

- Sitzungen liegen auf dem Server, 30 Tage; gespeichert wird nur ein SHA-256-Hash des Tokens.
- Cookie `qs_session`: httpOnly, Secure bei HTTPS, SameSite=Lax (bzw. None mit `CORS_ORIGINS`).
- Angemeldete sehen und beenden ihre Sitzungen (`/api/v1/me/sessions`).
- Ändernde Anfragen brauchen das CSRF-Token (Header `X-CSRF-Token`), siehe [Sicherheit](security.md).
