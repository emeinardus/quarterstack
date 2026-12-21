# Cloud-Verbrauch

Quarterdeck kann zeigen, wie viel ihrer Kontingente deine Cloud-Konten verbrauchen. **Im Kern ist kein Anbieter eingebaut.** Jeder Anbieter ist ein Plugin, das die Schnittstelle `UsageProvider` umsetzt (`packages/core/src/ports/usage.ts`):

| Teil | Bedeutung |
| --- | --- |
| `id`, `displayName` | z. B. `vercel`, „Vercel“ |
| `fields` | was beim Hinzufügen eines Kontos abgefragt wird (`secret` wird verschlüsselt gespeichert) |
| `test(credentials)` | prüft den Zugang, erkennt den Plan |
| `fetchUsage(credentials, period)` | liefert Kennzahlen: Schlüssel, Bezeichnung, Einheit, Wert, optional Grenzwert und Aufschlüsselung, `approximate` |

Plugins melden sich in einer `UsageProviderRegistry` an. Warnungen kommen bei 80 % und 95 % eines Grenzwerts, für jeden Anbieter gleich.

Stand: Die Schnittstelle funktioniert; Plugins (z. B. Vercel, Neon, Cloudflare, AWS) und die Ansicht sind geplant. Eigenes Plugin: Schnittstelle umsetzen und registrieren.
