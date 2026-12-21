# Übersicht und Navigation

## Heute

Die Startseite zeigt Folgendes, gelesen nur aus deiner eigenen Datenbank (beim Öffnen geht keine Anfrage an GitHub oder einen Cloud-Anbieter):

- **Zahlen:** heute fällige Aufgaben, überfällige Aufgaben, Pull Requests, die auf dein Review warten, offene Pull Requests.
- **Wartet auf dein Review:** offene Pull Requests (keine Entwürfe) in deinen ausgewählten Repositories, bei denen eines deiner verbundenen GitHub-Konten als Reviewer angefragt ist. Anfragen an Teams zählen nicht.
- **Aufgaben:** überfällige und heute fällige, die ältesten zuerst; direkt dort abhaken.
- **Aktivität:** die letzten Änderungen an Pull Requests, Issues, Aufgaben und Notizen, neueste zuerst. Filterbar nach Quelle (GitHub, Aufgaben, Notizen).
- **Cloud-Kontingent:** die drei Werte, die ihrem Limit am nächsten sind, wenn du [Cloud-Konten](cloud-usage.md) angelegt hast.
- **GitHub-Abgleich:** wann die Repositories zuletzt gelesen wurden und ob einer fehlschlug.

Der Projektfilter oben gilt für Zahlen, Listen und Aktivität. „Heute“ richtet sich nach der Zeitzone [deines Kontos](account.md).

Nach einem Update von einer früheren Version erscheinen Review-Anfragen, sobald die Repositories neu abgeglichen wurden (oder ein Webhook zum Pull Request ankam).

API: `GET /api/v1/dashboard?project=<id>&source=github|task|note`.

## Navigation

| Breite | Navigation |
| --- | --- |
| unter 768 px | Tabs unten: Heute, Projekte, Erfassen, Wissen, Mehr |
| 768 bis 1023 px | Seitenleiste auf Symbole eingeklappt; `»` klappt sie auf (wird in diesem Browser gemerkt) |
| ab 1024 px | Seitenleiste |

## Suche und Befehle

**⌘K** (Mac) oder **Strg+K** drücken, oder den Suchknopf der Seitenleiste nutzen. Tippen, um zu einer Seite zu springen, eine Aktion zu starten (Erfassen, Review, Release, GitHub verbinden) oder eigene Projekte, Aufgaben, Notizen, Lesezeichen und Skills zu finden. Pfeiltasten wählen, Enter öffnet, Escape schließt. Am Handy liegt die Suche unter **Wissen**.
