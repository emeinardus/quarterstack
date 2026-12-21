# Sicherheit

- **Eine Stelle für Secrets:** `quarterdeck.env` (Rechte 600) oder die Umgebung der Plattform. `<KEY>_FILE` liest Docker-/Kubernetes-Secrets. Secrets landen nie im Browser-Bundle oder in Logs.
- **Passwörter:** Argon2id. **Sitzungs-Tokens:** zufällige 256 Bit, gespeichert wird nur der SHA-256-Hash.
- **Cookies:** `qd_session` httpOnly; Secure bei HTTPS; SameSite=Lax, bzw. None mit `CORS_ORIGINS` für ein Frontend auf einer anderen Website.
- **CSRF:** Double Submit. Die Anmeldung liefert ein Token (auch in `GET /auth/status`); die Web-App sendet es bei jeder ändernden Anfrage als `X-CSRF-Token`.
- **Externe Anmeldung:** State und PKCE-Verifier liegen in einem signierten (HMAC mit `SESSION_SECRET`), 10 Minuten gültigen httpOnly-Cookie. Rücksprungziele sind auf die eigenen Adressen der Web-App beschränkt (kein Open Redirect). Konten werden nur über bestätigte E-Mails verknüpft.
- **Gespeicherte Tokens:** AES-256-GCM mit `ENCRYPTION_KEY`, neue Nonce je Wert, Schlüsselversionen für Rotation.
- **Setup-Modus:** einmaliger Setup-Code aus dem Log, Sperre nach fünf falschen Eingaben, Endpunkte nach der Einrichtung weg.
- **Sicherheitslücke melden:** bitte kein öffentliches Issue; „Report a vulnerability“ im Reiter Security des Repositorys nutzen ([SECURITY.md](../../SECURITY.md)).
- **Zugriffstoken:** `qd_pat_` plus 256 Zufallsbits, gespeichert wird nur der SHA-256-Hash, einmal sichtbar. Die Berechtigung `skills` erreicht nur `/api/v1/skills…`. Kein Token erreicht `/api/v1/tokens`, `/api/v1/auth…` oder `/api/v1/me/sessions…`, und keines kann das Konto ändern oder löschen. Ein ungültiges Token wird abgelehnt, nie stillschweigend zur Cookie-Sitzung. Hochgeladene Skills sind Daten und werden nie ausgeführt; `qd skills pull` lehnt unsichere Pfade ab und legt keine ausführbaren Dateien an.
- **GitHub-Schreibzugriffe:** Quarterdeck legt nur ein Release an, veröffentlicht einen Entwurf und fragt generierte Notes ab, jeweils nur auf deinen Klick, mit Prüfungen und einem Idempotency-Key gegen Doppelklicks. Ein Test schlägt fehl, sobald eine andere ändernde Anfrage an GitHub auftaucht. Siehe [Releases](releases.md). Reviews fügen genau eine Sache hinzu: das Posten einer Review in einen Pull Request, nur auf deinen Klick oder durch eine Regel, die du eingeschaltet hast, ohne je zu genehmigen oder zu mergen. Wie der Checkout bereinigt und Claude nur lesend gehalten wird, steht in [Claude-Reviews](reviews.md).
- **Cloud-Zugangsdaten:** wie andere Token verschlüsselt gespeichert, von der API nie ausgegeben, in Fehlermeldungen maskiert. Das Plugin „JSON-Endpunkt“ lehnt private Adressen standardmäßig ab und folgt nie Weiterleitungen. Anbieter-Plugins aus `QD_PLUGINS` sind vertrauenswürdiger Code: Der Betreiber wählt sie aus.
- **Push:** Der Server sendet nur an https-Adressen erlaubter Push-Dienste (`WEB_PUSH_ENDPOINT_HOSTS`), nie an IP-Adressen oder private Namen; ein angemeldetes Gerät kann den Server also nicht als Anfrage-Relais missbrauchen. Adressen und Schlüssel von Geräten werden nie wieder angezeigt. Siehe [Push-Nachrichten](push.md).
- **Anmeldefehler:** Falsche Passwörter werden je Konto und je Adresse in einem 15-Minuten-Fenster gezählt. Nach `LOGIN_MAX_FAILURES` Fehlversuchen (Standard 10; je Adresse das Fünffache) bekommen weitere Versuche `429` mit `Retry-After`; ein Erfolg setzt den Zähler zurück. Gezählt wird im Speicher je Serverprozess: Es bremst Raten, ersetzt aber weder eine Firewall noch ein starkes Passwort.
- **Header:** Jede Antwort trägt `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, eine strenge `Permissions-Policy` und `Cross-Origin-Opener-Policy`; über https zusätzlich `Strict-Transport-Security`. Die Seiten der Web-App tragen eine Content-Security-Policy: nur eigene Skripte, kein Einbetten, Verbindungen nur zum eigenen Server. Der Web-Container (Frontend auf eigener Adresse) setzt dieselben Header außer der Content-Security-Policy, weil er die API-Adresse nicht kennt; setze sie bei Bedarf an deinem Proxy.
- **Einstellungsseite:** nur Admins, nur Browser-Sitzung, Prüfung der ganzen Datei vor dem Schreiben, Secrets nie zurückgegeben, Verlauf ohne Werte. Siehe [Einstellungsseite](settings.md).
- **Abhängigkeiten:** `pnpm audit --prod` gehört zur Release-Prüfung. Bekannt ist eine Meldung zu `zod` (Speicherverbrauch beim Prüfen sehr großer Arrays, Linie 4); Quarterdeck nutzt zod 3, begrenzt jedes Array in Anfragen und Anfragen auf 1 MB (Skills: 12 MB, nur mit Zugangsdaten) und wechselt auf die korrigierte zod-Version, wenn der Konfigurationscode migriert wird.

## Den Verschlüsselungsschlüssel wechseln

Gespeicherte GitHub-Tokens und Cloud-Zugangsdaten sind mit `ENCRYPTION_KEY` verschlüsselt. So ersetzt du ihn:

1. Sicherung anlegen (`qd db export`) und den alten Schlüssel dazu aufbewahren.
2. Neuen Schlüssel erzeugen: `openssl rand -base64 32`.
3. `ENCRYPTION_KEY` auf den neuen und `ENCRYPTION_KEY_PREVIOUS` auf den alten Schlüssel setzen, dann neu starten. Ab jetzt lesen beide.
4. `qd keys rotate` mit derselben Konfiguration ausführen (Docker: `docker compose run --rm quarterdeck qd keys rotate`). Bei Serverless-Plattformen auf deinem Rechner mit diesen Werten und der Datenbank-Adresse.
5. `ENCRYPTION_KEY_PREVIOUS` entfernen und neu starten.

Werte, die keiner der beiden Schlüssel lesen kann, werden gemeldet und bleiben unverändert.
