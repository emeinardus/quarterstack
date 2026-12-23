# Logging and privacy

- **What:** structured JSON lines. `LOG_LEVEL` sets the detail (default `info`). `LOG_REQUESTS=true` adds one line per request with method, path, status and duration — never bodies, headers or cookies.
- **Where:** `LOG_DESTINATION=stdout` (default; Docker, Kubernetes or the platform collect it) or `file:/path/to/file.log`.
- **Never logged:** secrets. Keys such as `DATABASE_URL`, `SESSION_SECRET`, tokens, passwords, `Authorization` and `Cookie` headers are replaced by `[redacted]`.
- **No telemetry:** Quarterstack sends nothing to the project or to any vendor. Outgoing connections only go to services you configure (database, GitHub, sign-in provider, cloud providers).
