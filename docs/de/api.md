# HTTP-API (v1)

Alle Pfade beginnen mit `/api/v1`. Fehler kommen als `application/problem+json` (RFC 9457) mit `type`, `title`, `status`, `detail` und bei Validierung `errors[]` (`field`, `message`). Ändernde Anfragen brauchen den Header `X-CSRF-Token` (siehe [Sicherheit](security.md)).

| Methode und Pfad | Zugriff | Zweck |
| --- | --- | --- |
| `GET /meta` | öffentlich | Version, Setup-Modus, Funktionen, Treiber |
| `GET /auth/status` | öffentlich | angemeldet?, Registrierung offen?, aktive Anmeldemethoden, aktuelle Person, CSRF-Token |
| `POST /auth/register` | öffentlich | `{email, name, password, timezone?}`; wenn Registrierung offen |
| `POST /auth/login` | öffentlich | `{email, password}` |
| `POST /auth/logout` | öffentlich | beendet die Sitzung |
| `GET /auth/{oidc\|github}/start?redirect=` | öffentlich | startet die externe Anmeldung; `redirect` muss eine erlaubte Adresse der Web-App sein |
| `GET /auth/{oidc\|github}/callback` | öffentlich | Rücksprung vom Anbieter; zurück zur Web-App mit `?login=ok` oder `?login_error=` |
| `GET /me` | angemeldet | aktuelle Person |
| `GET /me/sessions`, `DELETE /me/sessions/{id}` | angemeldet | Sitzungen auflisten und beenden |
| `GET /projects?status=&area=&limit=&cursor=` | angemeldet | Projekte auflisten (geblättert) |
| `POST /projects`, `GET/PATCH/DELETE /projects/{id}` | angemeldet | anlegen, lesen, ändern, löschen |
| `GET /areas`, `POST /areas`, `PATCH /areas/{id}` | angemeldet | Bereiche auflisten, anlegen, umbenennen |
| `GET /tasks?project=&status=&priority=&due_before=&limit=&cursor=` | angemeldet | Aufgaben auflisten (geblättert); `status` und `priority` nehmen kommagetrennte Werte, unbekannte Werte werden ignoriert |
| `POST /tasks`, `GET/PATCH/DELETE /tasks/{id}` | angemeldet | Aufgabe anlegen, lesen, ändern, löschen |
| `GET /notes?project=&limit=&cursor=` | angemeldet | Notizen auflisten (geblättert) |
| `POST /notes`, `GET/PATCH/DELETE /notes/{id}` | angemeldet | Notiz anlegen, lesen, ändern, löschen |
| `GET /search?q=&kind=&limit=` | angemeldet | Projekte, Aufgaben und Notizen durchsuchen; `kind` ist eine kommagetrennte Liste aus `project`, `task`, `note`; Antwort `{ "items": [{kind, id, title, snippet}] }` |
| `POST /setup/unlock`, `/setup/test/db`, `/setup/complete` | nur Setup-Modus | Assistent (Header `X-Setup-Token`) |

Außerhalb von `/api/v1`: `GET /healthz` (Prozess läuft), `GET /readyz` (Datenbank erreichbar), `GET /config.json` (Laufzeit-Konfiguration der Web-App).
