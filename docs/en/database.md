# Database

[Deutsch](../de/database.md)

Quarterstack stores everything in one database. You choose it with `DATABASE_URL`, in the setup wizard or in the configuration. Both wizards take any `postgres://` link.

## SQLite (default)

A file next to the configuration. Nothing to run. It needs a disk that persists, so it does not work on serverless platforms.

## PostgreSQL next to Quarterstack

`docker compose --profile postgres up -d` starts a PostgreSQL container beside the app. Change the password in `deploy/compose/compose.yaml` before the first start. Link: `postgres://quarterstack:<password>@postgres:5432/quarterstack`.

## PostgreSQL on your own server

Copy `deploy/compose/database.yaml` to that server and run:

```bash
QS_DB_PASSWORD=<long random> QS_DB_BIND=<private address> docker compose -f database.yaml up -d
```

Link: `postgres://quarterstack:<password>@<private address>:5432/quarterstack` (write special characters in the password as `%XX`). This template does not encrypt: connect over a private network or a VPN and do not open the port to the internet. Without `QS_DB_BIND` the database only listens on the server itself.

## A provider

| Provider | Which link | Encryption |
| --- | --- | --- |
| Neon | The connection string from the dashboard; on serverless the pooled one | Already in the link (`sslmode=require`) |
| Supabase | *Connect* → *Session pooler* if your network has no IPv6, otherwise the direct connection | Add the certificate, see below |
| Amazon RDS, Aurora | The instance endpoint | Add the certificate, see below |
| Others (Azure, …) | Their connection string | Add `?sslmode=require` |

### Providers with their own certificate

Supabase and Amazon sign the server certificate themselves, so `sslmode=require` alone fails with "self-signed certificate". Download the CA certificate (Supabase: database settings, *SSL configuration*; Amazon: [global-bundle.pem](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem)) and point to it:

```
postgres://user:password@host:5432/database?sslmode=verify-full&sslrootcert=/data/ca.crt
```

With Docker, put the file into the data volume: `docker compose cp ca.crt quarterstack:/data/ca.crt`. On a platform without files (for example Vercel) this is not possible yet; `?sslmode=no-verify` encrypts but does not check who answers.

A link without `sslmode` is **not encrypted**. The wizards say so when the host is a public one.

## Moving later

[Backup and moving](backup-and-move.md) moves all data between SQLite and any PostgreSQL.
