# Sprache

Hauptsprache von Quarterdeck ist Englisch: Code, Commit-Nachrichten, Kommandozeile, Fehlermeldungen der API und Dokumentation. Die Dokumentation gibt es zusätzlich auf Deutsch.

## Weboberfläche

Die Web-App spricht **Englisch** und **Deutsch**.

- Beim ersten Besuch richtet sie sich nach dem Browser: Ein deutscher Browser bekommt Deutsch, jeder andere Englisch.
- Umschalten kannst du auf der Anmeldeseite, im Einrichtungsassistenten im Web und unter **Mehr → Sprache**.
- Angemeldet wird die Wahl unter **Mehr → Sprache** im Konto gespeichert und gilt auf allen deinen Geräten. Vor der Anmeldung liegt sie nur in diesem Browser (Local Storage). Beim Umschalten lädt die Seite neu.

## Meldungen vom Server

E-Mails, Push-Nachrichten und den Tagesüberblick schreibt der Server, sie folgen also nicht dem Browser. Die E-Mail zum Zurücksetzen des Passworts nutzt die Sprache deines Kontos. Alles andere verwendet instanzweit `NOTIFICATION_LANGUAGE` (Standard `en`, oder `de`), siehe [Konfiguration](configuration.md) und [Benachrichtigungen](notifications.md).

Die Fehlerdetails der API sind immer englisch; die Web-App zeigt sie unverändert an.

## Einen Text ergänzen (für Mitwirkende)

Jeder Text trägt beide Sprachen dort, wo er verwendet wird:

```ts
t("Save", "Speichern")
```

`t` liegt in `apps/web/src/i18n.ts`. Englisch steht zuerst. In einer Datei, die es verwendet, darf keine Variable `t` heißen.
