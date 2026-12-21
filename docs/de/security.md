# Sicherheit

- **Eine Stelle für Secrets:** `quarterdeck.env` (Rechte 600) oder die Umgebung der Plattform. `<KEY>_FILE` liest Docker-/Kubernetes-Secrets. Secrets landen nie im Browser-Bundle oder in Logs.
- **Passwörter:** Argon2id. **Sitzungs-Tokens:** zufällige 256 Bit, gespeichert wird nur der SHA-256-Hash.
- **Cookies:** `qd_session` httpOnly; Secure bei HTTPS; SameSite=Lax, bzw. None mit `CORS_ORIGINS` für ein Frontend auf einer anderen Website.
- **CSRF:** Double Submit. Die Anmeldung liefert ein Token (auch in `GET /auth/status`); die Web-App sendet es bei jeder ändernden Anfrage als `X-CSRF-Token`.
- **Externe Anmeldung:** State und PKCE-Verifier liegen in einem signierten (HMAC mit `SESSION_SECRET`), 10 Minuten gültigen httpOnly-Cookie. Rücksprungziele sind auf die eigenen Adressen der Web-App beschränkt (kein Open Redirect). Konten werden nur über bestätigte E-Mails verknüpft.
- **Gespeicherte Tokens:** AES-256-GCM mit `ENCRYPTION_KEY`, neue Nonce je Wert, Schlüsselversionen für Rotation.
- **Setup-Modus:** einmaliger Setup-Code aus dem Log, Sperre nach fünf falschen Eingaben, Endpunkte nach der Einrichtung weg.
- **Sicherheitslücke melden:** bitte kein öffentliches Issue; „Report a vulnerability“ im Reiter Security des Repositorys nutzen ([SECURITY.md](../../SECURITY.md)).
- **Zugriffstoken:** `qd_pat_` plus 256 Zufallsbits, gespeichert wird nur der SHA-256-Hash, einmal sichtbar. Die Berechtigung `skills` erreicht nur `/api/v1/skills…`. Kein Token erreicht `/api/v1/tokens`, `/api/v1/auth…` oder `/api/v1/me/sessions…`. Ein ungültiges Token wird abgelehnt, nie stillschweigend zur Cookie-Sitzung. Hochgeladene Skills sind Daten und werden nie ausgeführt; `qd skills pull` lehnt unsichere Pfade ab und legt keine ausführbaren Dateien an.
- **GitHub-Schreibzugriffe:** Quarterdeck legt nur ein Release an, veröffentlicht einen Entwurf und fragt generierte Notes ab, jeweils nur auf deinen Klick, mit Prüfungen und einem Idempotency-Key gegen Doppelklicks. Ein Test schlägt fehl, sobald eine andere ändernde Anfrage an GitHub auftaucht. Siehe [Releases](releases.md).
- **Cloud-Zugangsdaten:** wie andere Token verschlüsselt gespeichert, von der API nie ausgegeben, in Fehlermeldungen maskiert. Das Plugin „JSON-Endpunkt“ lehnt private Adressen standardmäßig ab und folgt nie Weiterleitungen. Anbieter-Plugins aus `QD_PLUGINS` sind vertrauenswürdiger Code: Der Betreiber wählt sie aus.
