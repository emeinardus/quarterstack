// SPDX-License-Identifier: AGPL-3.0-only
// The PostgreSQL driver encrypts only when the connection string asks for it, and checks the certificate against
// the public authorities. Both surprise people who paste a link from a provider, so we say it in words.

/** Local, private-network and container names: traffic to them does not cross the internet. */
function isLocalHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "" || h === "localhost" || h === "::1") return true;
  if (/^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h)) return true;
  if (/^(127|10)\.\d+\.\d+\.\d+$/.test(h) || /^192\.168\.\d+\.\d+$/.test(h) || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h)) return true;
  if (h.includes(":")) return false;
  return !h.includes(".") || h.endsWith(".local") || h.endsWith(".internal");
}

/** True when a PostgreSQL link goes to another machine over a public address without asking for encryption. */
export function isUnencryptedRemote(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "postgres:" && u.protocol !== "postgresql:") return false;
    const mode = u.searchParams.get("sslmode");
    const ssl = u.searchParams.get("ssl");
    if (mode ? mode !== "disable" : ssl === "true" || ssl === "1") return false;
    return !isLocalHost(u.searchParams.get("host") ?? u.hostname);
  } catch {
    return false;
  }
}

/** Adds what to do to a certificate error; other messages stay as they are. */
export function explainDatabaseError(message: string): string {
  if (!/self[- ]signed certificate|unable to (verify the first|get (local )?issuer) certificate/i.test(message)) return message;
  return `${message}. The provider signs its certificate itself: download its CA certificate and add ?sslmode=verify-full&sslrootcert=/path/to/ca.crt to the link (docs: "Database").`;
}
