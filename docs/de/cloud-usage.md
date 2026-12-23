# Cloud-Verbrauch

Quarterstack zeigt, wie viel ihrer Kontingente deine Cloud-Konten verbrauchen, und warnt bei 80 % und 95 %. **Im Kern ist kein Anbieter eingebaut.** Jedes Konto arbeitet über ein *Anbieter-Plugin*, und du legst Konten für alles an, was du nutzt: einen Hoster, einen Datenbankdienst, einen Objektspeicher, einen eigenen Server.

## In der Web-App

*Mehr → Cloud-Verbrauch*. Konto hinzufügen: Anbieter-Plugin wählen, dem Konto einen Namen geben, optional einen **Bereich** (deine eigenen Gruppen; Konten werden danach gruppiert), die Felder des Plugins und den Tag, an dem der Abrechnungszeitraum beginnt. Quarterstack **prüft die Verbindung vor dem Speichern**. Jedes Konto zeigt seine Zahlen als Balken (gelb ab 80 %, rot ab 95 %), die Zeit des letzten Abrufs und, falls der letzte Abruf scheiterte, den Grund. Ein fehlgeschlagener Abruf behält die letzten guten Zahlen.

Du kannst je Zahl ein **eigenes Limit** setzen (es gilt vor dem Limit, das ein Anbieter meldet), ein Konto pausieren, sofort aktualisieren oder entfernen (die gespeicherten Zugangsdaten werden mitgelöscht).

## Zugangsdaten

Zugangsdaten werden **verschlüsselt** gespeichert (AES-256-GCM mit `ENCRYPTION_KEY`). Sie verlassen den Server nie: Die API liefert nur, ob ein Geheimnis gesetzt ist. Ändert man ein Feld, wird die Verbindung neu geprüft. Ändert sich der Server in einer Adresse, müssen die Geheimnisse neu eingegeben werden; ein gespeicherter Schlüssel geht so nie an eine andere Stelle. Fehlermeldungen maskieren Zugangswerte.

## Eingebaute Anbieter-Plugins

| Plugin | Für | So funktioniert es |
| --- | --- | --- |
| **JSON-Endpunkt** (`http-json`) | jeden Dienst mit JSON-API | Adresse, optionaler Header (Name und geheimer Wert, z. B. `Authorization: Bearer …`) und eine Liste der zu lesenden Zahlen: `key \| Bezeichnung \| Einheit \| Pfad \| Limit`. Ein Pfad sieht aus wie `data.usage.bandwidth` oder `items[0].used`. |
| **Manuell** (`manual`) | Dienste ohne API | Du trägst die Zahlen selbst ein: `key \| Bezeichnung \| Einheit \| Wert \| Limit`. Zum Aktualisieren das Konto bearbeiten. Als Schätzwerte markiert. |
| **Vercel** (`vercel`) | Vercel-Teams | Zugriffstoken und Team-ID oder -Kurzname. Kosten (aufgeteilt nach Projekt) und Verbrauch je Dienst aus den Abrechnungsdaten. Vercel liefert sie nur in Tarifen mit Abrechnungsdaten. |
| **Neon** (`neon`) | Neon-Projekte | API-Key und Projekt-IDs. Rechenstunden, Speicher und Datentransfer im laufenden Abrechnungszeitraum von Neon (Neons Zeitraum, nicht der hier eingestellte Tag). Geht auch im Free-Tarif; Neon nennt die Werte ungefähr. |
| **Cloudflare Workers** (`cloudflare-workers`) | Workers | API-Token (Account Analytics: read) und Account-ID. Requests, Fehler und Subrequests. |

Die drei Anbieter-Plugins sind optional, nichts ist vorausgewählt. Sie sind gegen Attrappen nach der Dokumentation der Anbieter getestet, **noch nicht mit echten Konten**. Für AWS und Azure gibt es kein fertiges Plugin (deren signierte Anfragen brauchen ein eigenes).

Das Plugin „JSON-Endpunkt“ ruft die Adresse mit GET auf, folgt nie Weiterleitungen (ein Schlüssel im Header kann so nie an eine andere Adresse gehen), liest höchstens 1 MB und lehnt private und lokale Adressen sowie ungewöhnliche Ports ab, solange nicht `USAGE_ALLOW_PRIVATE_HOSTS=true` gesetzt ist. Header-Namen, die den Aufbau einer Anfrage ändern (`Host`, `Content-Length`, …), werden abgelehnt.

## Warnungen

Erreicht eine Zahl **80 %** oder **95 %** ihres Limits, bekommst du eine Benachrichtigung (Kategorie *Cloud-Verbrauch*; im Posteingang, per E-Mail, wenn du sie einschaltest). Jede Stufe wird **einmal pro Abrechnungszeitraum** gesendet.

## Wann abgerufen wird

Alle `USAGE_SYNC_INTERVAL` Minuten (Standard 60) je Konto. Mit `SCHEDULER=internal` prüft der Server jede Minute. Auf Plattformen ohne dauerhaft laufenden Prozess ruft ein Cron `GET` oder `POST /api/v1/internal/usage/run` mit `Authorization: Bearer <CRON_SECRET>` auf; die Antwort ist `{checked, synced, failed}`, abgerufen werden nur fällige Konten.

## Eigenes Plugin schreiben

Ein Plugin setzt `UsageProvider` um (`packages/core/src/ports/usage.ts`):

| Teil | Bedeutung |
| --- | --- |
| `id`, `displayName` | z. B. `mein-hoster`, „Mein Hoster“ (id: Kleinbuchstaben, Ziffern, Bindestriche) |
| `fields` | was eine Person einträgt (`secret: true` wird verschlüsselt gespeichert; `multiline: true` zeigt ein Textfeld; `destination: true` kennzeichnet ein einfaches Feld, das bestimmt, wohin die Geheimnisse gehen, etwa einen Hostnamen: Eine Änderung fragt sie neu ab, bei http(s)-Adressen immer) |
| `test(credentials)` | prüft den Zugang, liefert `{ok: true, accountLabel?, plan?}` oder `{ok: false, error}` |
| `fetchUsage(credentials, period)` | liefert `{approximate, plan?, metrics: [{key, label, unit, value, limit?, breakdown?}]}` für den Abrechnungszeitraum |

Das Plugin liegt in einem npm-Paket oder einer Datei, die `usageProviders` (ein Array) oder einen Default-Export liefert, und steht in `QS_PLUGINS` (Paketnamen oder absolute Dateipfade, kommagetrennt). **Ein Plugin ist Code, der auf deinem Server mit Zugriff auf die Zugangsdaten seiner Konten läuft: Installiere nur Plugins, denen du vertraust.** Ein Plugin, das sich nicht laden lässt, verhindert den Start, damit ein Tippfehler nicht unbemerkt bleibt. Die Ausgabe eines Plugins wird geprüft: Nur endliche Zahlen und kurze Texte bleiben erhalten; Aufrufe brechen nach 20 Sekunden ab.

```js
// /opt/qs/mein-hoster.mjs
export const usageProviders = [{
  id: "mein-hoster",
  displayName: "Mein Hoster",
  fields: [{ key: "token", label: "API-Token", secret: true, required: true }],
  async test({ token }) { /* API aufrufen */ return { ok: true, accountLabel: "acme" }; },
  async fetchUsage({ token }, period) {
    return { approximate: false, metrics: [{ key: "traffic", label: "Traffic", unit: "GB", value: 120, limit: 1000 }] };
  },
}];
```

`QS_PLUGINS=/opt/qs/mein-hoster.mjs`

## Stand

Funktioniert: Konten, verschlüsselte Zugangsdaten, die eingebauten Plugins, Plugin-Laden, Warnungen, Bereiche, die Ansicht. Fertige Plugins für einzelne Anbieter sind noch nicht dabei; bis dahin deckt das Plugin „JSON-Endpunkt“ jeden Anbieter mit einer Verbrauchs-API ab.
