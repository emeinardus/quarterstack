# Einrichtungsassistent

Fehlen Pflichtwerte (`QD_PUBLIC_URL`, `DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`), startet der Server im **Setup-Modus**. Dann antworten nur die Setup-Endpunkte und `/api/v1/meta`.

## Setup-Code

Der Container schreibt einen einmaligen Code ins Log:

```
Setup-Code: 7KQ4-M2XD-9PLA
```

Ohne den Code kann niemand den Assistenten benutzen. Nach fünf falschen Eingaben ist er 15 Minuten gesperrt. Bei jedem Start im Setup-Modus entsteht ein neuer Code; nach der Einrichtung antworten die Setup-Endpunkte mit 404.

## Schritte

1. **Setup-Code**
2. **Adresse und Datenbank**: öffentliche Adresse (wird erkannt), SQLite (eine Datei neben `quarterdeck.env`, in Docker `/data`; der Pfad ist änderbar) oder PostgreSQL mit Verbindungstest. Schlüssel, die schon in `quarterdeck.env` stehen, bleiben. Session-Secret, Encryption-Key und Webhook-Secret werden erzeugt und nie angezeigt.
3. **GitHub**: Registriere eine App mit den angezeigten Werten und trage Client-ID und Secret ein. Damit wird auch *Mit GitHub anmelden* aktiv. Du kannst ohne GitHub fertigstellen und es später auf der Seite *GitHub* verbinden.

Danach probiert der Assistent die Datenbank noch einmal aus, schreibt `quarterdeck.env` (Rechte 600, Backup `quarterdeck.env.bak`) und startet neu. Die Restart-Policy von Docker bringt die Instanz im normalen Modus zurück; ohne Prozessmanager endet der Server hier, und du startest ihn selbst wieder. Die Seite danach legt das erste Konto an, mit GitHub oder mit E-Mail und Passwort ([Anmeldung](sign-in.md#das-erste-konto)).

Alles andere richtest du dort ein, wo du es brauchst: E-Mail, OpenID Connect und Claude-Reviews in den [Einstellungen](settings.md), Push-Nachrichten je Gerät unter *Benachrichtigungen* (die Schlüssel erzeugt der Assistent).

## Im Terminal: `qd setup`

`qd setup` ist der Assistent für jede Art von Installation, auch für Plattformen, auf denen der Browser-Assistent nichts schreiben kann. Du startest ihn auf deinem eigenen Rechner aus einem Checkout des Repositorys (`pnpm install && pnpm build && pnpm qd setup`). Er fragt in dieser Reihenfolge:

1. **Wo das Backend läuft.** Jedes Ziel ist ein Plugin (`apps/cli/src/setup/targets`):
   | Ziel | Was der Assistent tut |
   | --- | --- |
   | Eigener Server oder Docker-Host | schreibt `quarterdeck.env` (Rechte 600) und prüft sie inklusive Datenbankverbindung |
   | Andere Plattform (AWS, Azure, Google Cloud, Kubernetes, Fly, Render, …) | schreibt `quarterdeck.platform.env` zum Import in die Variablen oder den Secret-Speicher der Plattform; dort läuft das Docker-Image |
   | Eigenes GitHub-Repository | legt ein kleines Repository an, das die Web-App auf deinen Webspace und das Backend zu Vercel bringt und Updates vorschlägt; siehe [Eigenes Betriebs-Repository](own-repository.md) |
   | Vercel | mit deinem Vercel-Token: legt das Projekt an oder aktualisiert es (Root Directory `deploy/vercel`), setzt die Variablen für Production (Secrets als *sensitive*) und startet ein Production-Deployment aus deinem Git-Repository |
2. **Wo die Daten liegen.** Ebenfalls Plugins (`apps/cli/src/setup/databases`): SQLite-Datei (nur für Ziele mit dauerhafter Festplatte), jedes PostgreSQL per Verbindungsadresse (selbst betrieben, Supabase, Amazon RDS, Azure Database, Neon, …) oder eine neue Neon-Datenbank, angelegt mit deinem Neon-API-Key (bei Serverless-Zielen über den Connection Pooler).
3. **Wo die Web-App liegt**: vom Backend unter einer Adresse mit ausgeliefert oder getrennt gehostet (dann werden auch API-Adresse und `CORS_ORIGINS` gesetzt).
4. **Anmeldung**: E-Mail und Passwort, OpenID Connect, GitHub; der Assistent nennt die Callback-URLs zum Eintragen.
5. **Push**: Push-Nachrichten im Browser (optional); die VAPID-Schlüssel werden für dich erzeugt. Siehe [Push-Nachrichten](push.md).
6. **Zusammenfassung**: alle Werte, Secrets maskiert. Vor deiner Bestätigung wird nichts geschrieben oder gesendet.

Am Ende gibt der Assistent den `Setup-Code` für das erste Konto aus.

Preview-Deployments von Vercel bekommen keine Variablen: Sie entstehen aus Branches, die noch niemand geprüft hat, und dürfen nicht an die Produktionsdatenbank. Hat eine frühere Version des Assistenten sie auch für Previews gesetzt, entferne sie in den Projekteinstellungen. Für funktionierende Previews setzt du Variablen mit eigener Datenbank und eigenen Schlüsseln.

**Noch einmal ausführen** ist für dieselbe Instanz ungefährlich: `SESSION_SECRET`, `ENCRYPTION_KEY`, Webhook-, Cron- und VAPID-Schlüssel bleiben, wie sie sind, denn gespeicherte Tokens sind damit verschlüsselt. Beim eigenen Server liest der Assistent sie aus `quarterdeck.env` (die vorige Datei bleibt als `quarterdeck.env.bak`), auf Vercel rührt er vorhandene Variablen nicht an. Bei einer anderen Plattform kann er sie nicht sehen: Behalte dort die Werte, die die Plattform hat.

Starte die Instanz auf dem eigenen Server danach neu (`docker compose restart quarterdeck`); sie liest die Datei nur beim Start.

### Ohne Fragen

```bash
QD_PUBLIC_URL=https://quarterdeck.example.org DATABASE_URL=sqlite:///data/quarterdeck.db qd setup --non-interactive
```

Das schreibt `quarterdeck.env` aus den Umgebungsvariablen des Befehls: jeder Schlüssel der [Konfiguration](configuration.md), auch als `KEY_FILE`. Fehlende Secrets der Instanz werden erzeugt, vorhandene bleiben. Würde eine Instanz mit dem Ergebnis nicht starten, wird nichts geschrieben und jedes Problem genannt.

Tokens für Vercel oder Neon werden nur während des Laufs genutzt und nicht gespeichert.

## Plattform oder Datenbank-Anbieter ergänzen

`BackendTarget` oder `DatabaseOption` (`apps/cli/src/setup/types.ts`) in einer Datei umsetzen und in `apps/cli/src/setup/registry.ts` eintragen. Die Anwendung selbst ändert sich nicht. Vorlagen, die eine Plattform braucht (wie `deploy/vercel`), liegen unter `deploy/`.

## Auf Serverless-Plattformen

Plattformen, die die Umgebung verwalten, können den Browser-Assistenten nicht ausführen: Dort lässt sich nichts schreiben. Nutze `qd setup` auf deinem Rechner; bis die Variablen gesetzt sind, nennt `/api/v1/meta` die fehlenden Schlüssel.

`qd setup` fragt außerdem, wie E-Mails versendet werden (gar nicht, SMTP, Postmark, Resend), und auf einem dauerhaft laufenden Server, ob Claude Pull Requests prüfen soll (Docker oder lokal, mit deinem Token). Beim Assistenten im Browser gehört beides in die Einstellungen danach.
