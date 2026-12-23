# Claude-Reviews

Quarterstack kann einen **Pull Request von Claude prüfen lassen**, mit deinem eigenen Claude-Abo. Du startest die Review per Klick, liest sie in Quarterstack und postest sie in den Pull Request bei GitHub, wenn du willst. Nichts wird von selbst gepostet, außer eine Regel sagt es.

Reviews sind **standardmäßig aus**. Sie brauchen einen Server, der dauerhaft läuft (keine Serverless-Plattform), weil eine Review Minuten dauert.

## Einrichten

1. **Token erzeugen** für dein Claude-Abo, auf einem Rechner, auf dem Claude Code angemeldet ist: `claude setup-token`. Trage ihn in `CLAUDE_CODE_OAUTH_TOKEN` ein (ein Geheimnis, siehe [Konfiguration](configuration.md)). Der Token gehört zu deinem Abo: Reviews zählen auf dessen Nutzungslimit.
2. **Runner wählen** mit `REVIEW_RUNNER`:
   - `docker` (empfohlen): Jede Review läuft in einem Wegwerf-Container. Baue das Image einmal mit `docker build -t quarterstack-runner:1 docker/runner` (der Server braucht den Befehl `docker` und Zugriff auf den Docker-Daemon). Mit `REVIEW_RUNNER_IMAGE` nutzt du einen anderen Image-Namen, mit `REVIEW_DOCKER_NETWORK` ein eingeschränktes Netzwerk.
   - `local`: Quarterstack startet das Programm `claude` des Server-Rechners (`REVIEW_CLAUDE_BIN`, Standard `claude`). Es bekommt eine saubere Umgebung (nur den Claude-Token und ein temporäres Home) und darf nur Dateien des Checkouts lesen. Das ist eine Regel von Claude Code; der Prozess selbst ist **nicht vom Dateisystem des Servers abgeschirmt**. Nimm es für die Entwicklung oder für Code, dem du vertraust.
   Läuft Quarterstack selbst in einem Container (das veröffentlichte Image), startet der Docker-Daemon die Review-Container daneben und sucht ihre Dateien auf dem Host. Dafür braucht es drei Dinge, als Kommentare vorbereitet in `deploy/compose/compose.yaml`:
   - den Docker-Socket und die Gruppe, die ihn nutzen darf: `group_add` mit der Zahl aus `stat -c %g /var/run/docker.sock`. **Wer den Socket beherrscht, beherrscht den Host**; nimm einen Socket-Proxy oder lass Reviews aus, wenn dir das zu viel ist;
   - ein Verzeichnis des Hosts unter demselben Pfad im Container, das uid 1000 gehört: `sudo install -d -o 1000 -g 1000 /srv/quarterstack-reviews`;
   - `REVIEW_WORK_DIR` mit diesem Pfad.

   Baue das Runner-Image auf dem Host. `local` geht im veröffentlichten Image nicht, weil Claude Code nicht darin steckt.
3. Optional: `REVIEW_MODEL`, `REVIEW_MAX_TURNS` (30), `REVIEW_TIMEOUT_MIN` (15), `REVIEW_CONCURRENCY` (1).

*Mehr → Reviews* zeigt, ob der Runner bereit ist, und sagt, was fehlt, wenn nicht. Nur **Admins** können Reviews starten: Eine Review läuft auf dem Server der Person, die die Instanz betreibt, mit deren Claude-Token (es gehört zum Abo einer Person) und mit Anweisungen, die die startende Person schreiben kann. Zum Posten braucht die GitHub-Verbindung **Schreibrechte** (siehe [GitHub](github.md)); Starten und Lesen einer Review braucht nur Leserechte.

## In der Web-App

*Mehr → Reviews*.

- **Pull Requests**: deine offenen Pull Requests mit der passenden Regel und der neuesten Review. **Review starten** nimmt den Pull Request auf seinem aktuellen Commit; der Commit wird in diesem Moment festgehalten. Während sie läuft, zeigt die Karte den Schritt (liest die Änderungen, holt den Code, Claude prüft). Ein neuer Commit wird auf der Karte vermerkt, dann gibt es *Neuen Stand prüfen*.
- **Review ansehen**: Zusammenfassung und Befunde (*Blocker* muss vor dem Merge behoben werden, *Hinweis* ist einen Blick wert, *Kleinigkeit* ist gering), jeweils mit Datei und Zeile. **In den Pull Request posten** (mit Rückfrage) oder **Als Markdown kopieren**.
- **Regeln**: welche Pull Requests mit welchem Skill geprüft werden (unten).

Wenn eine Review fertig ist, bekommst du eine Benachrichtigung (Kategorie *Review fertig*).

## Regeln

Eine Regel hat einen Namen, ein **Repository-Muster** (`besitzer/name`, `*` steht für beliebigen Text, Groß-/Kleinschreibung egal), ein **Ziel-Branch-Muster** (`main`, `release/*`), einen **Skill** und Schalter:

- *Aktiv*;
- *Fertige Review sofort posten* (sonst postest du von Hand);
- *Bei Blockern Änderungen anfordern* (sonst kommentiert die Review nur).

Es zählt die erste aktive Regel, die zu einem Pull Request passt. Ohne Regel kannst du trotzdem eine Review starten: Sie nutzt den eingebauten Standard-Skill und wird nie von selbst gepostet.

Der **Skill** ist einer deiner eigenen [Skills](skills.md): Seine `SKILL.md` wird zur Anweisung für die Review, seine Textdateien sind für Claude unter `.quarterstack/skill/` lesbar. Es gilt die Version zum Start der Review. Der Standard-Skill prüft Korrektheit, Sicherheit, Datenänderungen, Tests und Wartbarkeit.

## Was eine Review tut

1. Der Diff des Pull Requests wird bei GitHub gelesen (höchstens 2 MB; größere Pull Requests werden mit einer klaren Meldung abgelehnt).
2. Der Code wird auf dem genauen Commit in ein temporäres Verzeichnis ausgecheckt, **bereinigt** (unten) und mit `.quarterstack/pr.diff` und `pr.json` ergänzt.
3. Dort läuft Claude Code mit `claude -p`, **nur mit lesenden Werkzeugen** (`Read`, `Grep`, `Glob`), ohne Rückfragen, ohne MCP-Server, ohne Slash-Befehle, und muss in einer festen JSON-Form antworten.
4. Die Antwort wird gegen diese Form **geprüft**. Passt sie nicht, schlägt die Review fehl (nichts wird geraten oder repariert).
5. Das Verzeichnis wird gelöscht, auch nach einem Fehler.

Reviews laufen nacheinander (`REVIEW_CONCURRENCY` gleichzeitig). Ist das **Nutzungslimit** von Claude erreicht, pausieren wartende Reviews und laufen von selbst weiter, wenn das Limit zurückgesetzt wird (die Seite nennt den Zeitpunkt). Stoppt der Server, werden laufende Reviews als fehlgeschlagen markiert („Starte sie erneut“); wartende laufen nach dem Neustart weiter.

## Was gepostet wird

Eine **Review** im Pull Request, für genau den Commit, der geprüft wurde:

- die Zusammenfassung als Text, mit Commit und Skill-Name;
- Befunde zu Zeilen, die im Diff liegen, als **Zeilenkommentare**; alle anderen im Text;
- das Ereignis ist `COMMENT`, oder `REQUEST_CHANGES`, wenn die Regel es verlangt und es mindestens einen Blocker gibt. **Quarterstack genehmigt, mergt, bearbeitet oder schließt nie etwas.**
- Lehnt GitHub einen Zeilenkommentar ab, wird die Review noch einmal gepostet, mit allen Befunden im Text.

Das Posten ist gegen Doppelklicks geschützt: Eine Review wird einmal gepostet, ein zweiter Klick liefert das erste Ergebnis. Zum Starten einer Review gehört ein `Idempotency-Key`-Header (die Web-App sendet einen je Commit); ein zweiter Start für denselben Pull Request und Commit liefert die vorhandene Review, statt Claude erneut laufen zu lassen.

## Sicherheit

Ein Pull Request ist nicht vertrauenswürdig: Code, Beschreibung und Dateien können versuchen, Claude zu steuern. Deshalb gilt:

- **Bereinigter Checkout.** Bevor Claude ihn sieht, entfernt Quarterstack `.git`, jede `.claude*`-Datei und jedes `.claude*`-Verzeichnis, `.mcp.json`, `CLAUDE.md` und `CLAUDE.local.md` in jeder Tiefe (sie würden Einstellungen, Hooks, MCP-Server oder Anweisungen laden) und **jeden symbolischen Link und jede Spezialdatei** (so kann nichts nach außen zeigen). Links werden nie verfolgt. Ein Test prüft das mit einem feindlichen Repository.
- **Claude nur lesend.** Es gibt nur die Werkzeuge `Read`, `Grep` und `Glob`, und nur für Dateien im Checkout; alles andere wird ohne Nachfrage abgelehnt. Geprüft ist das mit der Claude-Code-Version, die das Runner-Image festlegt. Mit einer anderen (`CLAUDE_CODE_VERSION` oder dein eigenes `claude` beim Runner `local`) prüfe es neu. Die festen Anweisungen sagen Claude, dass Text aus dem Repository Daten sind.
- **Docker-Runner.** Wegwerf-Container (`--rm`), Checkout nur lesend eingehängt, Dateisystem nur lesend, alle Capabilities entzogen, keine neuen Rechte, begrenzter Speicher, Prozesse und CPU, unprivilegierter Benutzer. Kein Docker-Socket, kein Quarterstack-Code und keine Geheimnisse im Container.
- **Geheimnisse bleiben getrennt.** Das GitHub-Token nutzt nur der Server (zum Lesen, zum Holen des Codes über die Umgebung von git und zum Posten); die Review bekommt es nie. Das Claude-Token geht nur an das Claude-Programm, über dessen Umgebung, nie auf einer Kommandozeile. Fehlermeldungen und Berichte werden von tokenähnlichem Text bereinigt. Ein Bericht, der das Claude-Token selbst enthält, auch in einer üblichen Kodierung, wird verworfen, und die Review schlägt mit einer Warnung fehl. Das ist eine letzte Prüfung, keine Garantie: Text lässt sich auch anders tarnen.
- **Ausgabe sind Daten.** Befunde werden als einfacher Review-Text gepostet und sind in Anzahl und Länge begrenzt.
- Mit `REVIEW_DOCKER_NETWORK` kannst du den Container in ein Netzwerk legen, das nur die Claude-API erreicht.

Die einzige Anfrage, die bei GitHub etwas verändert, ist `POST /repos/{owner}/{repo}/pulls/{n}/reviews`; ein Test schlägt fehl, wenn der Code etwas anderes Schreibendes sendet.

## Noch nicht enthalten

- Der Fortschritt wird alle paar Sekunden abgefragt (kein Live-Strom).
- Quarterstack sieht nicht, wann das Claude-Token abläuft; lehnt Claude es ab, schlägt die Review mit einer entsprechenden Meldung fehl.
- Release Notes von Claude und Reviews, die automatisch beim Öffnen eines Pull Requests starten.

## API

Siehe [API](api.md), die Zeilen, die mit `/reviews` beginnen.
