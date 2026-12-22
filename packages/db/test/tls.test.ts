import { describe, expect, it } from "vitest";
import { explainDatabaseError, isUnencryptedRemote } from "../src/tls";

describe("database links", () => {
  it("notices a public host without encryption", () => {
    for (const url of ["postgres://u:p@db.example.com:5432/q", "postgresql://u:p@203.0.113.7/q", "postgres://u:p@db.example.com/q?sslmode=disable"]) expect(isUnencryptedRemote(url), url).toBe(true);
  });
  it("is quiet for local, private and container hosts, encrypted links and SQLite", () => {
    for (const url of ["postgres://u:p@localhost/q", "postgres://u:p@postgres:5432/q", "postgres://u:p@192.168.1.4/q", "postgres://u:p@10.0.0.2/q", "postgres://u:p@[::1]/q", "postgres://u:p@db.example.com/q?sslmode=require", "sqlite:///data/q.db", "nonsense"]) expect(isUnencryptedRemote(url), url).toBe(false);
  });
  it("says what to do about a certificate the provider signed itself", () => {
    expect(explainDatabaseError("self-signed certificate in certificate chain")).toContain("sslrootcert");
    expect(explainDatabaseError("password authentication failed")).toBe("password authentication failed");
  });
});
