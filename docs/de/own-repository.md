# Eigenes Betriebs-Repository

Ein kleines Repository von dir auf GitHub sagt, welche Version von Quarterdeck wo läuft, bringt sie dorthin und schlägt Updates vor. Den Ort für Backend, Web-App und Datenbank wählst du einzeln, und nichts ist vorausgewählt: ein eigener Server, Webspace, eine Plattform oder jedes andere System über ein Skript.

Zum Ausprobieren auf einem Rechner geht es nur mit Docker schneller: [Erste Schritte](getting-started.md).

## Wie es zusammenhängt

| | Repository von Quarterdeck | Dein Repository |
| --- | --- | --- |
| Enthält | den Programmcode | `quarterdeck.yaml` und zwei oder drei kurze Workflows, keinen Code |
| Veröffentlicht | fertige Dateien für jede Version | die Version, die du gewählt hast, an den Orten, die du gewählt hast |
| Ändert sich | mit jeder Version | wenn du eine Einstellung änderst oder ein Update annimmst |

Weil dein Repository keine Kopie des Codes enthält, führt ein Update nie zu Merge-Konflikten. Es darf privat sein.

## Anlegen

Du brauchst Node.js 22, einen GitHub-Account und die Zugangsdaten der Orte, die du nutzen willst.

```bash
node qd.cjs setup      # "A GitHub repository of your own" wählen
```

`qd.cjs` ist eine einzelne Datei aus den [Releases](getting-started.md#einrichtungsassistent-ohne-klonen). Der Assistent fragt nach:

1. **GitHub:** dem Account des Programms `gh` oder einem Token, das nur jetzt verwendet wird. Ist das Repository von Quarterdeck privat, auch nach einem Token, das es lesen darf.
2. **Backend:** wo es laufen soll. Was an einem Ort nicht geht, steht dabei. Der Zugang wird sofort ausprobiert.
3. **Web-App:** wohin sie soll, oder zusammen mit dem Backend. Bei Webspace zeigt er die Ordner und sagt, wenn in einem schon eine Website liegt.
4. **Datenbank, Adressen, Anmeldung, Mail:** wie im [Einrichtungsassistenten](setup-wizard.md).

Dann legt er das Repository an, speichert Passwörter und Schlüssel verschlüsselt als Repository-Secrets und startet die erste Veröffentlichung. Unter *Actions* siehst du den Fortschritt und was noch zu tun ist, zum Beispiel ein DNS-Eintrag. Danach ist nichts weiter nötig; *Actions → Deploy → Run workflow* prüft alles noch einmal.

Lege gleich danach den ersten Account an, mit dem `Setup-Code`, den der Assistent am Ende ausgibt.

**Bei zwei Adressen beide unter eine Domain legen.** Nimm Namen wie `deck.example.org` und `deck-api.example.org`. Sonst behandeln Browser sie als verschiedene Websites und blockieren die Anmeldung.

## quarterdeck.yaml

Web-App auf Webspace, Backend auf einem eigenen Server:

```yaml
version: 1.4.0            # oder edge: der neueste Stand von main, nicht stabil
frontend:
  type: sftp
  url: https://deck.example.org
  host: hosting.example.net
  user: me
  path: httpdocs          # der Ordner, auf den die Adresse zeigt
  hostKey: SHA256:...     # Schlüssel des Servers; ändert er sich, wird nichts veröffentlicht
backend:
  type: server
  url: https://deck-api.example.org
  host: server.example.org
  user: deploy
  hostKey: SHA256:...
settings:                 # jeder Schlüssel der Konfiguration, der nicht geheim ist
  LOG_LEVEL: info
```

Speichern veröffentlicht die Datei. Ein Fehler darin wird genannt, bevor sich etwas ändert. Soll ein Teil umziehen, änderst du seinen Block; der andere bleibt, wie er ist.

| `backend.type` | Wohin | Felder außer `url` | Secrets |
| --- | --- | --- | --- |
| `server` | ein Server mit Docker, über SSH | `host`, `port`, `user`, `hostKey`, `path`, `https`, `listen` | `BACKEND_SSH_KEY` oder `BACKEND_PASSWORD`; `REGISTRY_TOKEN`, solange das Image privat ist |
| `vercel` | Vercel, durch Hochladen der Dateien; Vercel bekommt keinen Zugriff auf deine Repositories | `project`, `team`, `region` | `VERCEL_TOKEN` |
| `script` | jedes andere System: ein Skript in deinem Repository | `run`, `keepsRunning` | was dein Skript braucht |
| `external` | läuft woanders und wird dort aktualisiert | | |

| `frontend.type` | Wohin | Felder außer `url` | Secrets |
| --- | --- | --- | --- |
| `backend` | zusammen mit dem Backend, unter einer Adresse (beide `url` gleich) | | |
| `sftp` | Webspace oder Server mit SFTP | `host`, `port`, `user`, `path`, `hostKey`, `replace` | `FRONTEND_PASSWORD` oder `FRONTEND_SSH_KEY` |
| `ftps` | Webspace mit verschlüsseltem FTP (FTPES) | `host`, `port`, `user`, `path`, `replace` | `FRONTEND_PASSWORD` |
| `github-pages` | GitHub Pages unter einer eigenen Domain | | |
| `script` | jeder andere Ort: ein Skript in deinem Repository | `run` | was dein Skript braucht |
| `external` | wird woanders aktualisiert | | |

- **Datenbank:** jede PostgreSQL, über das Secret `DATABASE_URL`; auf einem Server auch SQLite (`sqlite:///data/quarterdeck.db`). Zum Umziehen siehe [Sicherung und Umzug](backup-and-move.md).
- **`source: besitzer/name`** nimmt die Versionen eines Forks.
- **`replace: true`** erlaubt das erste Hochladen in einen Ordner, in dem schon Dateien liegen. Dateien mit anderen Namen bleiben.
- Unverschlüsseltes FTP wird nicht unterstützt: Es würde das Passwort lesbar übertragen.

### Ein eigener Server

Er braucht Docker mit dem Compose-Plugin, und der Benutzer muss es verwenden dürfen (Gruppe `docker`). Die Veröffentlichung schreibt `compose.yaml` in den Ordner `path` (sonst `quarterdeck`), lesbar nur für diesen Benutzer, und startet das Image. Die Daten liegen im Docker-Volume `quarterdeck_data`.

- `https: caddy` (Voreinstellung): Ein zweiter Container antwortet auf Port 80 und 443 und holt das Zertifikat selbst. Die Adresse muss auf den Server zeigen.
- `https: own`: Dein eigener Webserver hat das Zertifikat und reicht Anfragen an `listen` weiter (sonst `127.0.0.1:8080`).
- Eigene Ergänzungen kommen in `compose.override.yaml` im selben Ordner. Docker liest beide; eine Veröffentlichung fasst sie nie an.
- Mit `REVIEW_RUNNER: docker` unter `settings` und dem Secret `CLAUDE_CODE_OAUTH_TOKEN` gehen auch [Claude-Reviews](reviews.md). Der Container bekommt dann Zugriff auf Docker und damit die volle Kontrolle über den Server.

### Jedes andere System

Mit `type: script` startet die Veröffentlichung ein Skript aus deinem Repository (`deploy-backend.sh`, `deploy-frontend.sh`) und prüft danach, ob die neue Version antwortet. Das Skript bekommt das Container-Image, die fertigen Dateien, die vollständige Konfiguration und alle Repository-Secrets; die Kommentare oben darin erklären sie, mit Beispielen für Azure, Fly, Kubernetes, Cloudflare und andere. Gibt es für dein Werkzeug eine GitHub Action, füge sie in `.github/workflows/deploy.yml` als Schritt vor `qd.cjs deploy` ein, zum Beispiel für die Anmeldung.

`keepsRunning: false` ist für Function-Plattformen.

### Secrets

Unter *Settings → Secrets and variables → Actions*. Die Namen sind die der [Konfiguration](configuration.md). GitHub erlaubt keine Namen, die mit `GITHUB_` beginnen; davor kommt `QD_`, zum Beispiel `QD_GITHUB_CLIENT_SECRET`. Nach einer Änderung *Deploy* erneut starten.

Bewahre `ENCRYPTION_KEY` zusätzlich an einem sicheren Ort auf. GitHub zeigt ein Secret nie wieder an, und ohne diesen Schlüssel sind die gespeicherten Tokens in einer Datenbanksicherung nicht lesbar.

## Updates

Einmal am Tag sucht der Workflow *Update* nach einer neuen Version und öffnet einen Pull Request mit den Neuerungen. Nimmst du ihn an, wird die Version veröffentlicht; bis dahin ändert sich nichts. Eine noch neuere Version ersetzt den offenen Pull Request.

**Zurückgehen:** die frühere Version eintragen. Hat die neuere die Datenbank verändert, kann es sein, dass die frühere nicht startet; dann die Sicherung von vor dem Update einspielen.

Mit `version: edge` gibt es keine Pull Requests. *Actions → Deploy → Run workflow* nimmt den neuesten Stand.

## Was beim Veröffentlichen passiert

1. Die Dateien der Version werden geladen und ihre Prüfsummen verglichen.
2. Backend: Die Konfiguration wird auf Vollständigkeit geprüft und die neue Version an ihren Ort gebracht; danach muss sie dort mit ihrer Versionsnummer antworten.
3. Nur wenn das geklappt hat, folgt die Web-App. Unveränderte Dateien werden übersprungen, `index.html` kommt zuletzt. Gelöscht werden nur selbst hochgeladene Dateien, und erst zwei Versionen später.
4. Die Web-App wird wie von einem Browser geöffnet. Was nicht stimmt, wird genannt, zum Beispiel ein Webserver, der `.htaccess` ignoriert.

Die hochgeladene `.htaccess` ist für Apache und LiteSpeed. Andere Webserver müssen unbekannte Adressen mit `index.html` beantworten und die Header aus `deploy/docker/web.security-headers.conf` senden.

## Hintergrundaufgaben

Auf einem Server laufen sie von selbst. Eine Function-Plattform schläft zwischen den Anfragen; dort ruft der Workflow *Background jobs* einmal pro Stunde den Tagesüberblick, zurückgehaltene Benachrichtigungen und die Verbrauchswerte ab. Ein Tagesüberblick kommt deshalb bis zu einer Stunde nach seiner Zeit, bei viel Betrieb auf GitHub auch später. In einem privaten Repository verbraucht das etwa 750 Actions-Minuten im Monat. Für genaue Zeiten `.github/workflows/jobs.yml` löschen und die beiden Adressen jede Minute von einem Cron-Dienst aufrufen lassen, siehe [Benachrichtigungen](notifications.md).

[Claude-Reviews](reviews.md) brauchen einen Server, der dauerhaft läuft.

## Quarterdeck selbst verändern

Forke das Repository und schalte dort Actions ein. Jeder Push auf `main` deines Forks veröffentlicht einen Stand. Trage in `quarterdeck.yaml` `source: du/quarterdeck` und `version: edge` ein. Neue Versionen kommen mit *Sync fork* von GitHub in deinen Fork. Die Lizenz (AGPL) verlangt, dass du den Leuten, die deine Instanz nutzen, deinen geänderten Code anbietest; der Link in der App zeigt dann auf deinen Fork.

Aus einem Checkout, ohne etwas zu veröffentlichen:

```bash
pnpm build && pnpm bundle:release
qd deploy --release dist/release     # in einem Ordner mit quarterdeck.yaml, Secrets als Umgebungsvariablen
```

`--web-only` und `--backend-only` veröffentlichen nur eine Hälfte.

### Einen Ort ergänzen

Ein Ort ist ein Objekt in einer Datei: `apps/cli/src/deploy/backends/` oder `frontends/`, eingetragen in der `index.ts` dort. Es nennt seine Felder für `quarterdeck.yaml`, sagt, was nicht geht, stellt im Assistenten seine Fragen und veröffentlicht (`apps/cli/src/deploy/adapter.ts`). Konfiguration prüfen, herunterladen, auf die neue Version warten, Workflows und Assistent kommen von außen; sonst ändert sich nichts.
