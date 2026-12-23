# Push-Nachrichten

Quarterstack kann **Push-Nachrichten** an deine Browser und Handys schicken, damit eine Benachrichtigung dich auch erreicht, wenn die App zu ist. Push ist ein dritter Kanal neben *In der App* und *Per E-Mail* (siehe [Benachrichtigungen](notifications.md)). Er ist **standardmäßig aus**.

## Einschalten (wer die Instanz betreibt)

Push braucht ein **VAPID-Schlüsselpaar**: Der Server signiert seine Nachrichten mit dem privaten Schlüssel, Browser bekommen den öffentlichen.

- **Mit dem Wizard:** `qs setup` fragt „Push-Nachrichten an Browser schicken?“; der Browser-Wizard schaltet es immer ein. Niemand bekommt eine Nachricht, bevor er sie auf einem Gerät erlaubt. Beide erzeugen die Schlüssel und schreiben `WEB_PUSH=on`, `VAPID_PUBLIC_KEY` und `VAPID_PRIVATE_KEY` in `quarterstack.env`.
- **Von Hand:** `qs vapid` gibt die drei Zeilen aus. Trage sie in `quarterstack.env` oder in die Variablen deiner Plattform ein (der private Schlüssel ist ein Geheimnis; nimm `VAPID_PRIVATE_KEY_FILE`, wenn du Geheimnisse in Dateien hältst).

Weitere Schlüssel (siehe [Konfiguration](configuration.md)):

| Schlüssel | Bedeutung |
| --- | --- |
| `VAPID_SUBJECT` | Kontakt für die Push-Dienste, `mailto:du@example.org` oder eine https-Adresse. Standard: `QS_PUBLIC_URL`. |
| `WEB_PUSH_ENDPOINT_HOSTS` | Push-Dienste, an die der Server senden darf. Standard: Google (Chrome, Android), Mozilla (Firefox), Apple (Safari) und Microsoft (Edge). `*` erlaubt jeden öffentlichen https-Dienst, etwa einen eigenen UnifiedPush-Server. |

Ändere die Schlüssel später nicht: Jedes Gerät müsste sich neu anmelden.

Der Browser erlaubt Push nur auf einer **https**-Adresse (`localhost` zählt mit). Auf iPhone und iPad füge Quarterstack zuerst zum Home-Bildschirm hinzu.

## Einschalten (jede Person, jedes Gerät)

*Mehr → Benachrichtigungen → Push auf deinen Geräten → Auf diesem Gerät einschalten.* Der Browser fragt einmal nach der Erlaubnis. Wähle dann unter *Wohin?*, für welche Kategorien du **Push** willst; standardmäßig ist keine an. *Testnachricht* schickt eine Nachricht an alle deine Geräte. Jedes Gerät steht in der Liste und lässt sich entfernen; ein entferntes Gerät bekommt sofort nichts mehr.

Bis zu 10 Geräte je Person. Ein Gerät, das der Push-Dienst als nicht mehr vorhanden meldet oder das 10-mal in Folge fehlschlägt, entfernt der Server selbst.

## Was gesendet wird

Titel, ein kurzer Text (200 Zeichen) und der Link der Benachrichtigung, zwischen Server und Browser Ende-zu-Ende verschlüsselt (RFC 8291) und mit VAPID signiert (RFC 8292). Der Push-Dienst deines Browsers (Google, Mozilla, Apple, Microsoft) transportiert die Nachricht, kann sie aber nicht lesen; er erfährt, dass *eine* Nachricht an *dieses* Gerät ging und wann. Ist dir das zu viel, lass Push aus. Eine Nachricht wartet höchstens 24 Stunden auf ein Gerät, das offline ist.

## Sicherheit

- **Der Server sendet nur dorthin, wo er darf.** Ein Gerät meldet seine eigene Adresse an; ohne Prüfung könnte jeder den Server Anfragen an beliebige Adressen senden lassen. Adressen müssen https sein, ohne Zugangsdaten, ein öffentlicher Hostname (keine IP-Adresse, kein `localhost`, `.local`, `.internal`) und zu einem erlaubten Push-Dienst gehören. Auch mit `*` werden private Namen abgelehnt.
- Adresse und Schlüssel eines Geräts werden **nie wieder angezeigt**, auch dir nicht; die Liste zeigt eine Bezeichnung (etwa „Firefox auf Linux“) und einen kurzen Fingerabdruck, damit dein Browser seinen Eintrag findet.
- Nachrichten enthalten nur `http`- und `https`-Links; alles andere wird verworfen.
- `VAPID_PRIVATE_KEY` ist ein Geheimnis: nie in der App, in der API oder im Log. Der öffentliche Schlüssel geht an die Browser, so ist es gedacht.
- Abmelden beendet Push auf diesem Gerät, ebenso wenn sich dort jemand anderes anmeldet. Läuft eine Sitzung nur ab, geht Push bis dahin weiter.
- Push in der App auszuschalten (oder `WEB_PUSH=off`) stoppt jedes Senden; gespeicherte Geräte bleiben, bis du sie entfernst.

## Nicht enthalten

- Keine Einstellungen für Ton oder Zähler; es gelten die Einstellungen des Browsers.
- Keine Wiederholung: Eine Nachricht, die der Push-Dienst ablehnt, wird nicht erneut gesendet (nur als Fehlversuch des Geräts gezählt).
- Kein Push-Protokoll wie beim E-Mail-Versand.

## API

Siehe [API](api.md), die Zeilen, die mit `/notifications/push` beginnen.
