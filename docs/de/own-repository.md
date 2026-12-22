# Eigenes Betriebs-Repository

Für den Fall, dass Web-App, Backend und Datenbank an verschiedenen Orten laufen, zum Beispiel die Web-App auf normalem Webspace, das Backend bei Vercel und die Datenbank bei Neon. Ein kleines Repository von dir auf GitHub sagt, welche Version wo läuft, bringt sie dorthin und schlägt Updates vor.

Für alles auf einem Server ist Docker einfacher: [Erste Schritte](getting-started.md).

## Wie es zusammenhängt

| | Repository von Quarterdeck | Dein Repository |
| --- | --- | --- |
| Enthält | den Programmcode | `quarterdeck.yaml` und drei kurze Workflows, keinen Code |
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
2. **Web-App:** wohin sie soll. Bei Webspace verbindet er sich sofort, zeigt die Ordner und sagt, wenn ein Passwort falsch ist oder im Ordner schon eine Website liegt.
3. **Backend:** einem Vercel-Token und dem Namen des Projekts.
4. **Datenbank, Adressen, Anmeldung, Mail:** wie im [Einrichtungsassistenten](setup-wizard.md).

Dann legt er das Repository an, speichert Passwörter und Schlüssel verschlüsselt als Repository-Secrets und startet die erste Veröffentlichung. Unter *Actions* siehst du den Fortschritt und den DNS-Eintrag, den die Adresse des Backends braucht. Ist dieser Eintrag angelegt, ist nichts weiter nötig; *Actions → Deploy → Run workflow* prüft alles noch einmal.

Lege gleich danach den ersten Account an, mit dem `Setup-Code`, den der Assistent am Ende ausgibt.

**Zwei Adressen unter einer Domain.** Nimm Namen wie `deck.example.org` und `deck-api.example.org`. Sonst behandeln Browser sie als verschiedene Websites und blockieren die Anmeldung.

## quarterdeck.yaml

```yaml
version: 1.4.0            # oder edge: der neueste Stand von main, nicht stabil
frontend:
  type: sftp
  url: https://deck.example.org
  host: hosting.example.net
  user: me
  path: httpdocs          # der Ordner, auf den die Adresse zeigt
  hostKey: SHA256:...     # Schlüssel des Servers; ändert er sich, wird nichts hochgeladen
backend:
  type: vercel
  url: https://deck-api.example.org
  project: quarterdeck
settings:                 # jeder Schlüssel der Konfiguration, der nicht geheim ist
  LOG_LEVEL: info
```

Speichern veröffentlicht die Datei. Ein Fehler darin wird genannt, bevor sich etwas ändert.

| `frontend.type` | Wohin | Felder außer `url` | Secrets |
| --- | --- | --- | --- |
| `sftp` | Webspace oder Server mit SFTP | `host`, `port`, `user`, `path`, `hostKey`, `replace` | `FRONTEND_PASSWORD` oder `FRONTEND_SSH_KEY` |
| `ftps` | Webspace mit verschlüsseltem FTP (FTPES) | `host`, `port`, `user`, `path`, `replace` | `FRONTEND_PASSWORD` |
| `github-pages` | GitHub Pages unter einer eigenen Domain | | |
| `folder` | jeder andere Anbieter: die Dateien landen in `path` (sonst `site`), den Schritt zum Veröffentlichen ergänzt du | `path` | |
| `external` | wird nicht von hier veröffentlicht | | |

| `backend.type` | Wohin | Felder außer `url` | Secrets |
| --- | --- | --- | --- |
| `vercel` | Vercel, durch Hochladen der Dateien; Vercel bekommt keinen Zugriff auf deine Repositories | `project`, `team`, `region` | `VERCEL_TOKEN` |
| `external` | läuft woanders, zum Beispiel mit Docker; dort aktualisierst du es | | |

- **Datenbank:** jede PostgreSQL, über das Secret `DATABASE_URL`. Zum Umziehen siehe [Sicherung und Umzug](backup-and-move.md).
- **`source: besitzer/name`** nimmt die Versionen eines Forks.
- **`replace: true`** erlaubt das erste Hochladen in einen Ordner, in dem schon Dateien liegen. Dateien mit anderen Namen bleiben.
- Unverschlüsseltes FTP wird nicht unterstützt: Es würde das Passwort lesbar übertragen.

### Secrets

Unter *Settings → Secrets and variables → Actions*. Die Namen sind die der [Konfiguration](configuration.md). GitHub erlaubt keine Namen, die mit `GITHUB_` beginnen; davor kommt `QD_`, zum Beispiel `QD_GITHUB_CLIENT_SECRET`. Nach einer Änderung *Deploy* erneut starten.

Bewahre `ENCRYPTION_KEY` zusätzlich an einem sicheren Ort auf. GitHub zeigt ein Secret nie wieder an, und ohne diesen Schlüssel sind die gespeicherten Tokens in einer Datenbanksicherung nicht lesbar.

## Updates

Einmal am Tag sucht der Workflow *Update* nach einer neuen Version und öffnet einen Pull Request mit den Neuerungen. Nimmst du ihn an, wird die Version veröffentlicht; bis dahin ändert sich nichts. Eine noch neuere Version ersetzt den offenen Pull Request.

**Zurückgehen:** die frühere Version eintragen. Hat die neuere die Datenbank verändert, kann es sein, dass die frühere nicht startet; dann die Sicherung von vor dem Update einspielen.

Mit `version: edge` gibt es keine Pull Requests. *Actions → Deploy → Run workflow* nimmt den neuesten Stand.

## Was beim Veröffentlichen passiert

1. Die Dateien der Version werden geladen und ihre Prüfsummen verglichen.
2. Backend: Die Konfiguration wird geprüft, die Variablen gesetzt (nur Produktion), die Dateien hochgeladen; danach muss das neue Backend Version und Datenbank bestätigen.
3. Nur wenn das geklappt hat, folgt die Web-App. Unveränderte Dateien werden übersprungen, `index.html` kommt zuletzt. Gelöscht werden nur selbst hochgeladene Dateien, und erst zwei Versionen später.
4. Die Web-App wird wie von einem Browser geöffnet. Was nicht stimmt, wird genannt, zum Beispiel ein Webserver, der `.htaccess` ignoriert.

Die hochgeladene `.htaccess` ist für Apache und LiteSpeed. Andere Webserver müssen unbekannte Adressen mit `index.html` beantworten und die Header aus `deploy/docker/web.security-headers.conf` senden.

## Hintergrundaufgaben

Ein Serverless-Backend schläft zwischen den Anfragen. Der Workflow *Background jobs* ruft einmal pro Stunde den Tagesüberblick, zurückgehaltene Benachrichtigungen und die Verbrauchswerte ab. Ein Tagesüberblick kommt deshalb bis zu einer Stunde nach seiner Zeit, bei viel Betrieb auf GitHub auch später. In einem privaten Repository verbraucht das etwa 750 Actions-Minuten im Monat. Für genaue Zeiten `.github/workflows/jobs.yml` löschen und die beiden Adressen jede Minute von einem Cron-Dienst aufrufen lassen, siehe [Benachrichtigungen](notifications.md).

[Claude-Reviews](reviews.md) brauchen einen Server, der dauerhaft läuft, und sind mit diesem Aufbau nicht möglich.

## Quarterdeck selbst verändern

Forke das Repository und schalte dort Actions ein. Jeder Push auf `main` deines Forks veröffentlicht einen Stand. Trage in `quarterdeck.yaml` `source: du/quarterdeck` und `version: edge` ein. Neue Versionen kommen mit *Sync fork* von GitHub in deinen Fork. Die Lizenz (AGPL) verlangt, dass du den Leuten, die deine Instanz nutzen, deinen geänderten Code anbietest; der Link in der App zeigt dann auf deinen Fork.

Aus einem Checkout, ohne etwas zu veröffentlichen:

```bash
pnpm build && pnpm bundle:release
qd deploy --release dist/release     # in einem Ordner mit quarterdeck.yaml, Secrets als Umgebungsvariablen
```

`--web-only` und `--backend-only` veröffentlichen nur eine Hälfte.
