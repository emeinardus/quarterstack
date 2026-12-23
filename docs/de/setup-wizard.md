# Einrichtungsassistent

Fehlen Pflichtwerte (`QS_PUBLIC_URL`, `DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`), startet der Server im **Setup-Modus**. Dann antworten nur die Setup-Endpunkte und `/api/v1/meta`.

## Setup-Code

Der Container schreibt einen einmaligen Code ins Log:

```
Setup-Code: 7KQ4-M2XD-9PLA
```

Ohne den Code kann niemand den Assistenten benutzen. Nach fünf falschen Eingaben ist er 15 Minuten gesperrt. Bei jedem Start im Setup-Modus entsteht ein neuer Code; nach der Einrichtung antworten die Setup-Endpunkte mit 404.

## Schritte

1. **Setup-Code**
2. **Adresse und Datenbank**: öffentliche Adresse (wird erkannt), SQLite (eine Datei neben `quarterstack.env`, in Docker `/data`; der Pfad ist änderbar) oder PostgreSQL mit Verbindungstest. Schlüssel, die schon in `quarterstack.env` stehen, bleiben. Session-Secret, Encryption-Key und Webhook-Secret werden erzeugt und nie angezeigt.
3. **GitHub**: Registriere eine App mit den angezeigten Werten und trage Client-ID und Secret ein. Damit wird auch *Mit GitHub anmelden* aktiv. Du kannst ohne GitHub fertigstellen und es später auf der Seite *GitHub* verbinden.

Danach probiert der Assistent die Datenbank noch einmal aus, schreibt `quarterstack.env` (Rechte 600, Backup `quarterstack.env.bak`) und startet neu. Die Restart-Policy von Docker bringt die Instanz im normalen Modus zurück; ohne Prozessmanager endet der Server hier, und du startest ihn selbst wieder. Die Seite danach legt das erste Konto an, mit GitHub oder mit E-Mail und Passwort ([Anmeldung](sign-in.md#das-erste-konto)).

Alles andere richtest du dort ein, wo du es brauchst: E-Mail, OpenID Connect und Claude-Reviews in den [Einstellungen](settings.md), Push-Nachrichten je Gerät unter *Benachrichtigungen* (die Schlüssel erzeugt der Assistent).

## Im Terminal: `qs setup`

`qs setup` ist der Assistent für jede Art von Installation. Starte ihn auf deinem eigenen Rechner: `node qs.cjs setup` mit der Datei aus den [Releases](getting-started.md#einrichtungsassistent-ohne-klonen) oder `pnpm qs setup` in einem Checkout. Er fragt zuerst nach der Sprache, Englisch oder Deutsch; `--lang de` oder `--lang en` überspringt diese Frage.

**Drei Wege:**

| Weg | Was passiert |
| --- | --- |
| Online, fertig eingerichtet | Du wählst die Orte für Backend, Web-App und Datenbank. Ein Repository von dir bringt alles dorthin und holt Updates: [Eigenes Betriebs-Repository](own-repository.md) |
| Auf diesem Rechner oder Server, mit Docker | schreibt eine fertige `compose.yaml`; du startest es mit `docker compose up -d` |
| Nur eine Datei mit den Einstellungen | schreibt `platform.env` für eine Plattform, die du selbst einrichtest; es wird nichts veröffentlicht |

**Ein Ordner für alles.** Alle Dateien kommen in `Quarterstack` auf deinem Desktop, auf einem Rechner ohne Desktop in dein Home-Verzeichnis, darin ein Ordner je Instanz. Der Assistent legt eine Kopie von sich dazu und *Quarterstack Setup*, um ihn beim nächsten Mal per Doppelklick zu öffnen. `--dir <Ordner>` nimmt einen anderen Ort. Im Docker-Image, in einem Checkout oder neben einer `quarterstack.env` oder `compose.yaml` schreibt der Assistent stattdessen dorthin, als `quarterstack.env`.

**Was bereitliegen sollte** für den Online-Weg: ein GitHub-Konto, der Ort fürs Backend, eine Domain mit Zugriff auf ihre DNS-Einstellungen und eine PostgreSQL-Datenbank (nicht auf einem eigenen Server). Soll die Web-App auf einen Webspace, sollte er schon existieren, mit der Adresse darauf angelegt und HTTPS eingeschaltet.

**Beim Beantworten:**

- Wähle mit den Pfeiltasten und Enter; `←` oder `<` geht eine Frage zurück. Wo du tippst, übernimmt Enter den Vorschlag in Klammern. Deine Antworten bleiben als Vorschlag erhalten, auch Tokens und Passwörter.
- Alles wird sofort ausprobiert: Rechte des GitHub-Accounts, Vercel-Token und Projektname, Zugang und Ordner des Webspace, SSH und Docker auf einem Server, die Verbindung zur Datenbank.
- Die Zusammenfassung am Ende zeigt alle Teile. Leg los oder ändere einen Teil. Vorher wird nichts angelegt oder geändert.
- Geht danach etwas schief, bleiben alle Antworten erhalten: eine ändern oder es noch einmal versuchen. Erreicht GitHub deinen Webspace nicht, kann der Assistent die Web-App von deinem Rechner hochladen.
- Eine Datenbank, die schon zu einem Quarterstack gehört, wird erkannt: nimm eine andere oder mach mit ihren Daten weiter (mit dem früheren Schlüssel funktionieren auch die gespeicherten Verbindungen weiter).
- Farben richten sich nach `NO_COLOR`; ohne echtes Terminal ist alles einfacher Text mit Nummern zum Eintippen.

Beim Online-Weg wartet der Assistent dann auf die Veröffentlichung und zeigt, was noch zu tun ist, zum Beispiel den DNS-Eintrag. Der Setup-Code für deinen Account und der Schlüssel zum Entschlüsseln stehen in der Datei `keys.txt` im Ordner der Instanz, damit sie nicht in einem Screenshot landen. Übernimm beide in deinen Passwort-Manager und lösche die Datei.

**Noch einmal ausführen** ist ungefährlich. Auf diesem Rechner bleiben die Schlüssel der Instanz, wie sie sind, und die vorige Datei bleibt mit der Endung `.bak`; starte die Instanz danach neu. Bei einem vorhandenen Repository fragt der Assistent, ob du seine Einstellungen ändern willst, dann bleiben die Schlüssel, oder neu anfangen möchtest.

### Ohne Fragen

```bash
QS_PUBLIC_URL=https://quarterstack.example.org DATABASE_URL=sqlite:///data/quarterstack.db qs setup --non-interactive
```

Das schreibt `quarterstack.env` aus den Umgebungsvariablen des Befehls: jeder Schlüssel der [Konfiguration](configuration.md), auch als `KEY_FILE`. Fehlende Secrets der Instanz werden erzeugt, vorhandene bleiben. Würde eine Instanz mit dem Ergebnis nicht starten, wird nichts geschrieben und jedes Problem genannt.

Ein API-Schlüssel für Neon wird nur während des Laufs genutzt und nicht gespeichert. Zugangsdaten für ein Betriebs-Repository liegen dort als verschlüsselte Secrets.

## Plattform oder Datenbank-Anbieter ergänzen

Ein Datenbank-Anbieter ist eine `DatabaseOption` (`apps/cli/src/setup/types.ts`) in einer Datei, eingetragen in `apps/cli/src/setup/registry.ts`. Orte für Backend und Web-App: [Einen Ort ergänzen](own-repository.md#einen-ort-ergänzen).

## Auf Serverless-Plattformen

Plattformen, die die Umgebung verwalten, können den Browser-Assistenten nicht ausführen: Dort lässt sich nichts schreiben. Nutze `qs setup` auf deinem Rechner; bis die Variablen gesetzt sind, nennt `/api/v1/meta` die fehlenden Schlüssel.

`qs setup` fragt außerdem, wie E-Mails versendet werden (gar nicht, SMTP, Postmark, Resend), und auf einem dauerhaft laufenden Server, ob Claude Pull Requests prüfen soll (Docker oder lokal, mit deinem Token). Beim Assistenten im Browser gehört beides in die Einstellungen danach.
