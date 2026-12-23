<!-- Generated from packages/config/src/docs.ts by `pnpm docs:generate`. Do not edit by hand. -->

# Konfiguration

Alle Werte stehen an einer Stelle: in `quarterstack.env` oder in den Umgebungsvariablen der Plattform. Vorrang (niedrig nach hoch): Standardwerte, `quarterstack.env`, `<KEY>_FILE`, Prozess-Umgebung. `qs config check --connect` prüft alles auf einmal.

Status *geplant*: Der Wert wird schon geprüft, die Funktion dahinter ist aber noch nicht gebaut.

## Pflichtwerte

| Schlüssel | Status | Beschreibung |
| --- | --- | --- |
| `QS_PUBLIC_URL` | aktiv | Adresse, unter der Menschen Quarterstack öffnen. Daraus entstehen Links in E-Mails und, ohne QS_API_URL, die API-Adresse. Bei getrennt gehostetem Frontend ist es die Adresse des Frontends. Beispiel: `https://quarterstack.example.org` |
| `DATABASE_URL` | aktiv | Verbindung zur Datenbank. Das Schema wählt den Treiber: sqlite:///pfad/datei.db oder postgres://… (jeder PostgreSQL-Anbieter). SQLite nur mit dauerhafter Festplatte, nicht auf Serverless-Plattformen. **Secret.** Beispiel: `postgres://user:pass@host:5432/quarterstack` |
| `SESSION_SECRET` | aktiv | Mindestens 32 zufällige Zeichen. Signiert den kurzlebigen Anmelde-Cookie externer Anbieter. Wird vom Assistenten bzw. von qs config init erzeugt. **Secret.** |
| `ENCRYPTION_KEY` | aktiv | 32 Byte, base64. Verschlüsselt gespeicherte Tokens (GitHub, Cloud-Konten) mit AES-256-GCM. Wird erzeugt; nicht verlieren, sonst sind gespeicherte Tokens unlesbar. **Secret.** |

## Anmeldung

| Schlüssel | Status | Beschreibung |
| --- | --- | --- |
| `AUTH_METHODS` | aktiv | Kommagetrennte Liste der Anmeldemethoden: local (E-Mail und Passwort), oidc (OpenID Connect), github. Standard: local. Mindestens eine. Beispiel: `local,oidc` |
| `OIDC_ISSUER` | aktiv | Issuer-URL des OpenID-Connect-Anbieters (Keycloak, Authentik, Auth0, Microsoft Entra, Google, Supabase Auth …). Pflicht, wenn AUTH_METHODS oidc enthält. Beispiel: `https://id.example.org/realms/main` |
| `OIDC_CLIENT_ID` | aktiv | Client-ID der beim OIDC-Anbieter registrierten Anwendung. Redirect-URI dort: <API-Adresse>/v1/auth/oidc/callback. |
| `OIDC_CLIENT_SECRET` | aktiv | Client-Secret der OIDC-Anwendung. **Secret.** |
| `OIDC_DISPLAY_NAME` | aktiv | Beschriftung des Anmelde-Buttons. Standard: Single Sign-On. Beispiel: `Firmen-Login` |
| `OIDC_SCOPES` | aktiv | Angefragte Scopes. Standard: openid email profile. |
| `SIGNUP_MODE` | aktiv | Wer ein Konto anlegen darf: first-user (nur das erste Konto, wird Admin; Standard), open (jeder), closed (niemand). Gilt auch für neue Personen über OIDC oder GitHub. |

## GitHub

| Schlüssel | Status | Beschreibung |
| --- | --- | --- |
| `GITHUB_CLIENT_ID` | aktiv | Client-ID der GitHub-App oder OAuth-App dieser Instanz. Optional; ohne bleiben GitHub-Funktionen aus. Wird auch für „Mit GitHub anmelden“ verwendet. |
| `GITHUB_CLIENT_SECRET` | aktiv | Client-Secret zur Client-ID. Nur zusammen mit GITHUB_CLIENT_ID. **Secret.** |
| `GITHUB_WEBHOOK_SECRET` | aktiv | Prüft die Signatur eingehender GitHub-Webhooks (Adresse: <API-Adresse>/v1/webhooks/github). Ohne diesen Wert werden Webhooks abgelehnt. Wird erzeugt. **Secret.** |
| `GITHUB_AUTH_MODE` | aktiv | oauth (klassische OAuth-App; Standard) oder app (GitHub App mit feinen Rechten und Token, die nach 8 Stunden automatisch erneuert werden). Bei oauth fragt Quarterstack die Rechte aus GITHUB_SCOPES an, bei app stehen die Rechte an der App. |
| `GITHUB_SCOPES` | aktiv | Rechte, die beim Verbinden eines GitHub-Kontos angefragt werden. Standard: repo (private und öffentliche Repositories). public_repo reicht, wenn du nur öffentliche Repositories brauchst. Beispiel: `public_repo` |
| `GITHUB_URL` | aktiv | Webadresse von GitHub für Anmeldung und Verbinden. Standard: https://github.com. Für einen GitHub Enterprise Server zusammen mit GITHUB_API_URL ändern. Beispiel: `https://github.example.org` |
| `GITHUB_API_URL` | aktiv | Adresse der GitHub-API. Standard: https://api.github.com. Bei einem GitHub Enterprise Server meist <Adresse>/api/v3. Beispiel: `https://github.example.org/api/v3` |
| `GITHUB_APP_ID` | *geplant* | ID der GitHub App. Wird derzeit nicht gebraucht: Quarterstack arbeitet mit Client-ID und Client-Secret der App. |
| `GITHUB_APP_SLUG` | aktiv | Kurzname der GitHub App aus ihrer Adresse (github.com/apps/<name>). Damit zeigt die GitHub-Seite einen Link zum Installieren der App. Nur bei GITHUB_AUTH_MODE=app. |
| `GITHUB_APP_PRIVATE_KEY` | *geplant* | Private Key der GitHub App. Wird derzeit nicht gebraucht. **Secret.** |

## Betrieb

| Schlüssel | Status | Beschreibung |
| --- | --- | --- |
| `DATABASE_MIGRATE_ON_START` | aktiv | Migrationen beim Start ausführen (Standard: true). Auf false setzen, wenn du qs db migrate selbst ausführst. |
| `QS_API_URL` | aktiv | Adresse der API, wenn sie nicht unter QS_PUBLIC_URL/api läuft (z. B. Backend auf einer Serverless-Plattform). Daraus entstehen die Callback-URLs der Anmeldung. Beispiel: `https://api.example.org/api` |
| `CORS_ORIGINS` | aktiv | Kommagetrennte Adressen eines getrennt gehosteten Frontends. Setzt CORS und Cookies mit SameSite=None; Secure. Empfehlung: Frontend und API auf derselben Domain (z. B. app. und api.), weil manche Browser Cookies fremder Websites blockieren. Beispiel: `https://app.example.org` |
| `TRUST_PROXY` | aktiv | Hinter einem Reverse Proxy (Traefik, Caddy, nginx), damit Client-IPs stimmen: true für genau einen Proxy, sonst ihre Anzahl (2) oder ihre Adressen (10.0.0.0/8, loopback). Nicht setzen, wenn der Server direkt erreichbar ist. |
| `LOGIN_MAX_FAILURES` | aktiv | Wie oft eine Anmeldung je Konto in 15 Minuten scheitern darf, bevor weitere Versuche mit 429 abgelehnt werden (je Adresse das Fünffache). 0 schaltet die Sperre aus. Gezählt wird im Speicher je Serverprozess. Beispiel: `10` |
| `LOG_LEVEL` | aktiv | fatal, error, warn, info (Standard), debug oder trace. |
| `LOG_FORMAT` | *geplant* | json (Standard) oder pretty. |
| `LOG_DESTINATION` | aktiv | Wohin Logs gehen: stdout (Standard; Docker oder die Plattform sammeln sie) oder file:/pfad. Es gibt keine Telemetrie. Beispiel: `file:/data/quarterstack.log` |
| `BOOKMARK_FETCH` | aktiv | true (Standard): Beim Speichern eines Lesezeichens liest der Server Titel und Beschreibung der Seite. false: es wird nichts abgerufen, du gibst den Titel selbst an. Beispiel: `true` |
| `BOOKMARK_ALLOW_PRIVATE_HOSTS` | aktiv | false (Standard): Lesezeichen dürfen keine Adressen im lokalen Netz, auf diesem Rechner oder die Cloud-Metadaten-Adresse abrufen (Schutz vor SSRF). true erlaubt sie und beliebige Ports, nur für Entwicklung oder ein vertrauenswürdiges Intranet. Beispiel: `false` |
| `SCHEDULER` | aktiv | internal (Standard): der Server prüft jede Minute, ob ein Daily Digest fällig ist. off auf Serverless-Plattformen, dort ruft ein Cron den Endpunkt auf (siehe CRON_SECRET). Beispiel: `internal` |
| `CRON_SECRET` | aktiv | Schaltet POST /api/v1/internal/digest/run ein, das ein externer Cron jede Minute aufruft (Header Authorization: Bearer <Wert>). Mindestens 24 Zeichen. Ohne Wert antwortet der Endpunkt mit 404. **Secret.** |
| `LOG_REQUESTS` | aktiv | true: eine Zeile je Anfrage (Methode, Pfad, Status, Dauer), nie Inhalte oder Header. |
| `ENCRYPTION_KEY_PREVIOUS` | aktiv | Alter Schlüssel während eines Schlüsselwechsels: damit verschlüsselte Werte bleiben lesbar, bis `qs keys rotate` sie neu geschrieben hat. **Secret.** |
| `USAGE_SYNC_INTERVAL` | aktiv | Minuten zwischen Verbrauchsabrufen bei Cloud-Konten (Standard 60). Der Server prüft jede Minute (SCHEDULER=internal) oder ein Cron ruft /api/v1/internal/usage/run auf. Beispiel: `60` |
| `USAGE_ALLOW_PRIVATE_HOSTS` | aktiv | false (Standard): Das Plugin „JSON-Endpunkt“ ruft keine Adressen im lokalen Netz, auf diesem Rechner oder die Cloud-Metadaten-Adresse ab (Schutz vor SSRF). true erlaubt sie und beliebige Ports, nur für Entwicklung oder ein vertrauenswürdiges Intranet. Beispiel: `false` |
| `QS_PLUGINS` | aktiv | Kommagetrennte Liste von Anbieter-Plugins für den Cloud-Verbrauch: npm-Paketnamen oder absolute Dateipfade. Ein Plugin ist Code, der auf dem Server läuft: nur Pakete eintragen, denen du vertraust. Ein Plugin, das sich nicht laden lässt, verhindert den Start. Beispiel: `@firma/quarterstack-usage-cloudflare` |
| `QS_SOURCE_URL` | aktiv | Link zum Quellcode dieser Instanz. Pflicht nach AGPL, wenn du den Code änderst. |
| `PORT` | aktiv | HTTP-Port des Servers (Standard 8080). |

## Treiber und Anbieter

| Schlüssel | Status | Beschreibung |
| --- | --- | --- |
| `QUEUE_DRIVER` | *geplant* | Hintergrund-Jobs: database (Standard), redis oder memory (nur Entwicklung). |
| `REDIS_URL` | *geplant* | Pflicht bei QUEUE_DRIVER=redis. **Secret.** Beispiel: `redis://redis:6379` |
| `MAIL_DRIVER` | aktiv | E-Mail-Versand: log (nur ins Log; Standard), smtp, postmark, resend. |
| `NOTIFICATION_LANGUAGE` | aktiv | Sprache der Benachrichtigungen und E-Mails für Konten ohne eigene Sprachwahl: en (Standard) oder de. Beispiel: `en` |
| `MAIL_FROM` | aktiv | Absender der E-Mails. Beispiel: `Quarterstack <qs@example.org>` |
| `SMTP_URL` | aktiv | SMTP-Zugang, Pflicht bei MAIL_DRIVER=smtp. **Secret.** Beispiel: `smtps://user:pass@smtp.example.org:465` |
| `MAIL_API_KEY` | aktiv | API-Key für postmark oder resend. **Secret.** |
| `STORAGE_DRIVER` | *geplant* | Dateispeicher: local (Standard) oder s3 (jeder S3-kompatible Dienst). |
| `STORAGE_PATH` | *geplant* | Ordner für STORAGE_DRIVER=local. Standard: /data/files. |
| `S3_ENDPOINT` | *geplant* | Endpunkt des S3-Dienstes (leer für AWS). |
| `S3_BUCKET` | *geplant* | Bucket-Name. |
| `S3_ACCESS_KEY` | *geplant* | Zugriffsschlüssel. |
| `S3_SECRET_KEY` | *geplant* | Geheimer Schlüssel. **Secret.** |
| `WEB_PUSH` | aktiv | Push-Benachrichtigungen im Browser: on oder off (Standard). Braucht die VAPID-Schlüssel; `qs setup` erzeugt sie, oder `qs vapid`. |
| `VAPID_PUBLIC_KEY` | aktiv | Öffentlicher VAPID-Schlüssel für Web Push (base64url). Wird an Browser weitergegeben. |
| `VAPID_PRIVATE_KEY` | aktiv | Privater VAPID-Schlüssel für Web Push (base64url). Mit dem öffentlichen Schlüssel erzeugt, nie ändern ohne neue Abos. **Secret.** |
| `VAPID_SUBJECT` | aktiv | Kontakt für die Push-Dienste, `mailto:` oder https-Adresse. Standard: QS_PUBLIC_URL. Beispiel: `mailto:you@example.org` |
| `WEB_PUSH_ENDPOINT_HOSTS` | aktiv | Push-Dienste, an die der Server senden darf (Komma-getrennt, Endungen zählen mit; `*` erlaubt jeden öffentlichen https-Dienst, etwa für einen eigenen UnifiedPush-Server). Schutz davor, dass der Server an beliebige Adressen sendet. |

## Claude-Reviews

| Schlüssel | Status | Beschreibung |
| --- | --- | --- |
| `REVIEW_RUNNER` | aktiv | Claude-Reviews: off (Standard), docker (Wegwerf-Container je Lauf, empfohlen) oder local (Programm auf dem Server, nicht isoliert). Braucht einen dauerhaft laufenden Server. |
| `CLAUDE_CODE_OAUTH_TOKEN` | aktiv | Token der eigenen Claude-Subscription aus `claude setup-token`. Pflicht, wenn REVIEW_RUNNER nicht off ist. **Secret.** |
| `REVIEW_MODEL` | aktiv | Optionales Modell für Reviews. |
| `REVIEW_MAX_TURNS` | aktiv | Höchstzahl an Schritten je Review (Standard 30). |
| `REVIEW_TIMEOUT_MIN` | aktiv | Abbruch nach so vielen Minuten (Standard 15). |
| `REVIEW_CONCURRENCY` | aktiv | Gleichzeitige Reviews (Standard 1). |
| `REVIEW_RUNNER_IMAGE` | aktiv | Container-Image des Runners (Standard quarterstack-runner:1). Baue es mit `docker build -t quarterstack-runner:1 docker/runner`. |
| `REVIEW_DOCKER_NETWORK` | aktiv | Optional: Docker-Netzwerk des Review-Containers, z. B. ein Netzwerk, das nur die Claude-API erreicht. Leer = Standardnetzwerk. |
| `REVIEW_WORK_DIR` | aktiv | Verzeichnis für die Checkouts der Reviews (Standard: temporäres Verzeichnis). Pflicht, wenn Quarterstack selbst in einem Container läuft und REVIEW_RUNNER=docker ist: ein Verzeichnis des Hosts, das unter demselben Pfad eingehängt ist. Beispiel: `/srv/quarterstack-reviews` |
| `REVIEW_CLAUDE_BIN` | aktiv | Programm `claude` für REVIEW_RUNNER=local (Standard `claude`). |

## Nur als Prozess-Variable

| Schlüssel | Status | Beschreibung |
| --- | --- | --- |
| `QS_ENV_FILE` | aktiv | Pfad zur Konfigurationsdatei. Standard: ./quarterstack.env. Beispiel: `/data/quarterstack.env` |
| `QS_WEB_DIR` | aktiv | Ordner mit dem gebauten Frontend, das der Server mit ausliefert. |
| `QS_SUPERVISED` | aktiv | Auf 1 setzen, wenn ein Prozessmanager (Docker mit restart-Regel, systemd, Kubernetes) den Server nach dem Beenden neu startet. Erst dann bietet die Einstellungsseite einen Neustart-Knopf an. Das Docker-Image setzt es. Beispiel: `1` |
| `<KEY>_FILE` | aktiv | Liest den Wert eines Schlüssels aus einer Datei (Docker- und Kubernetes-Secrets). Nicht zusammen mit dem Schlüssel selbst. Beispiel: `DATABASE_URL_FILE=/run/secrets/db` |

