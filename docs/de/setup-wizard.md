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
5. **Prüfen und speichern**: schreibt `quarterdeck.env` (Rechte 600, Backup `quarterdeck.env.bak`) und startet neu. Die Restart-Policy von Docker bringt die Instanz im normalen Modus zurück.

## Im Terminal

`qd setup` stellt dieselben Fragen und schreibt dieselbe Datei.

## Auf Serverless-Plattformen

Auf Plattformen, die die Umgebung verwalten (z. B. Vercel), kann nichts geschrieben werden. Der Assistent wird nicht angeboten; `/api/v1/meta` nennt die fehlenden Schlüssel, und du setzt sie als Umgebungsvariablen der Plattform.
