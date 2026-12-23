# Datenbank

[English](../en/database.md)

Quarterstack speichert alles in einer Datenbank. Du wählst sie mit `DATABASE_URL`, im Einrichtungsassistenten oder in der Konfiguration. Beide Assistenten nehmen jeden `postgres://`-Link.

## SQLite (Standard)

Eine Datei neben der Konfiguration. Es muss nichts laufen. Sie braucht eine dauerhafte Festplatte und geht deshalb nicht auf Serverless-Plattformen.

## PostgreSQL neben Quarterstack

`docker compose --profile postgres up -d` startet einen PostgreSQL-Container neben der App. Ändere vor dem ersten Start das Passwort in `deploy/compose/compose.yaml`. Link: `postgres://quarterstack:<Passwort>@postgres:5432/quarterstack`.

## PostgreSQL auf deinem eigenen Server

Kopiere `deploy/compose/database.yaml` auf den Server und starte:

```bash
QS_DB_PASSWORD=<lang und zufällig> QS_DB_BIND=<private Adresse> docker compose -f database.yaml up -d
```

Link: `postgres://quarterstack:<Passwort>@<private Adresse>:5432/quarterstack` (Sonderzeichen im Passwort als `%XX` schreiben). Die Vorlage verschlüsselt nicht: Verbinde über ein privates Netz oder ein VPN und öffne den Port nicht ins Internet. Ohne `QS_DB_BIND` hört die Datenbank nur auf dem Server selbst.

## Ein Anbieter

| Anbieter | Welcher Link | Verschlüsselung |
| --- | --- | --- |
| Neon | Die Verbindungsadresse aus dem Dashboard; bei Serverless die mit Pooler | Steht schon im Link (`sslmode=require`) |
| Supabase | *Connect* → *Session pooler*, wenn dein Netz kein IPv6 hat, sonst die direkte Verbindung | Zertifikat angeben, siehe unten |
| Amazon RDS, Aurora | Der Endpunkt der Instanz | Zertifikat angeben, siehe unten |
| Andere (Azure, …) | Deren Verbindungsadresse | `?sslmode=require` anhängen |

### Anbieter mit eigenem Zertifikat

Supabase und Amazon signieren das Serverzertifikat selbst, deshalb scheitert `sslmode=require` allein mit „self-signed certificate“. Lade das CA-Zertifikat herunter (Supabase: Datenbank-Einstellungen, *SSL configuration*; Amazon: [global-bundle.pem](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem)) und verweise darauf:

```
postgres://user:password@host:5432/database?sslmode=verify-full&sslrootcert=/data/ca.crt
```

Mit Docker legst du die Datei ins Daten-Volume: `docker compose cp ca.crt quarterstack:/data/ca.crt`. Auf einer Plattform ohne Dateien (zum Beispiel Vercel) geht das noch nicht; `?sslmode=no-verify` verschlüsselt, prüft aber nicht, wer antwortet.

Ein Link ohne `sslmode` ist **unverschlüsselt**. Die Assistenten sagen das bei einem öffentlichen Host.

## Später umziehen

[Sicherung und Umzug](backup-and-move.md) zieht alle Daten zwischen SQLite und jedem PostgreSQL um.
