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
2. **Adresse und Datenbank**: öffentliche Adresse (wird erkannt), SQLite mit einem Klick oder PostgreSQL mit Verbindungstest. Session-Secret, Encryption-Key und Webhook-Secret werden erzeugt und nie angezeigt.
3. **GitHub** (optional): Client-ID und Secret einer OAuth-App. Callback: `<Adresse>/api/v1/github/callback`. Lässt sich später nachholen.
4. **Anmeldung**: E-Mail und Passwort, OpenID Connect und/oder GitHub. Siehe [Anmeldung](sign-in.md).
5. **Push** (optional, auf der letzten Seite): Push-Nachrichten im Browser. Die VAPID-Schlüssel werden für dich erzeugt. Siehe [Push-Nachrichten](push.md).
6. **Prüfen und speichern**: schreibt `quarterdeck.env` (Rechte 600, Backup `quarterdeck.env.bak`) und startet neu. Die Restart-Policy von Docker bringt die Instanz im normalen Modus zurück. Die Seite danach legt das erste Konto an; der nötige Code ist schon eingetragen ([Anmeldung](sign-in.md#das-erste-konto)).

## Im Terminal: `qd setup`

`qd setup` ist der Assistent für jede Art von Installation, auch für Plattformen, auf denen der Browser-Assistent nichts schreiben kann. Du startest ihn auf deinem eigenen Rechner aus einem Checkout des Repositorys (`pnpm install && pnpm build && pnpm qd setup`). Er fragt in dieser Reihenfolge:

1. **Wo das Backend läuft.** Jedes Ziel ist ein Plugin (`apps/cli/src/setup/targets`):
   | Ziel | Was der Assistent tut |
   | --- | --- |
   | Eigener Server oder Docker-Host | schreibt `quarterdeck.env` (Rechte 600) und prüft sie inklusive Datenbankverbindung |
   | Andere Plattform (AWS, Azure, Google Cloud, Kubernetes, Fly, Render, …) | schreibt `quarterdeck.platform.env` zum Import in die Variablen oder den Secret-Speicher der Plattform; dort läuft das Docker-Image |
   | Vercel | mit deinem Vercel-Token: legt das Projekt an oder aktualisiert es (Root Directory `deploy/vercel`), setzt die Variablen für Production (Secrets als *sensitive*) und startet ein Production-Deployment aus deinem Git-Repository |
2. **Wo die Daten liegen.** Ebenfalls Plugins (`apps/cli/src/setup/databases`): SQLite-Datei (nur für Ziele mit dauerhafter Festplatte), jedes PostgreSQL per Verbindungsadresse (selbst betrieben, Supabase, Amazon RDS, Azure Database, Neon, …) oder eine neue Neon-Datenbank, angelegt mit deinem Neon-API-Key (bei Serverless-Zielen über den Connection Pooler).
3. **Wo die Web-App liegt**: vom Backend unter einer Adresse mit ausgeliefert oder getrennt gehostet (dann werden auch API-Adresse und `CORS_ORIGINS` gesetzt).
4. **Anmeldung**: E-Mail und Passwort, OpenID Connect, GitHub; der Assistent nennt die Callback-URLs zum Eintragen.
5. **Push**: Push-Nachrichten im Browser (optional); die VAPID-Schlüssel werden für dich erzeugt. Siehe [Push-Nachrichten](push.md).
6. **Zusammenfassung**: alle Werte, Secrets maskiert. Vor deiner Bestätigung wird nichts geschrieben oder gesendet.

Am Ende gibt der Assistent den `Setup-Code` für das erste Konto aus.

Preview-Deployments von Vercel bekommen keine Variablen: Sie entstehen aus Branches, die noch niemand geprüft hat, und dürfen nicht an die Produktionsdatenbank. Hat eine frühere Version des Assistenten sie auch für Previews gesetzt, entferne sie in den Projekteinstellungen. Für funktionierende Previews setzt du Variablen mit eigener Datenbank und eigenen Schlüsseln.

Tokens für Vercel oder Neon werden nur während des Laufs genutzt und nicht gespeichert.

## Plattform oder Datenbank-Anbieter ergänzen

`BackendTarget` oder `DatabaseOption` (`apps/cli/src/setup/types.ts`) in einer Datei umsetzen und in `apps/cli/src/setup/registry.ts` eintragen. Die Anwendung selbst ändert sich nicht. Vorlagen, die eine Plattform braucht (wie `deploy/vercel`), liegen unter `deploy/`.

## Auf Serverless-Plattformen

Plattformen, die die Umgebung verwalten, können den Browser-Assistenten nicht ausführen: Dort lässt sich nichts schreiben. Nutze `qd setup` auf deinem Rechner; bis die Variablen gesetzt sind, nennt `/api/v1/meta` die fehlenden Schlüssel.

`qd setup` fragt außerdem, wie E-Mails versendet werden (gar nicht, SMTP, Postmark, Resend), und auf einem dauerhaft laufenden Server, ob Claude Pull Requests prüfen soll (Docker oder lokal, mit deinem Token). Der Assistent im Browser fragt dasselbe im Schritt *E-Mail und Reviews*.
