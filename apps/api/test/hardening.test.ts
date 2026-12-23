import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FailureLimiter } from "../src/http/rate-limit";
import { agent, readyApp } from "./helpers";

describe("FailureLimiter", () => {
  it("refuses after too many failures, forgets them after the window, and resets on success", () => {
    let now = 1_000_000;
    const l = new FailureLimiter(3, 60_000, () => now);
    for (let i = 0; i < 3; i++) {
      l.assertAllowed("a");
      l.fail("a");
    }
    expect(() => l.assertAllowed("a")).toThrow(/too many failed attempts/);
    expect(() => l.assertAllowed("b")).not.toThrow();
    expect(() => l.assertAllowed("a", 5)).not.toThrow();
    now += 61_000;
    expect(() => l.assertAllowed("a")).not.toThrow();
    l.fail("a");
    l.reset("a");
    l.fail("a");
    l.fail("a");
    expect(() => l.assertAllowed("a")).not.toThrow();
  });

  it("is off with 0 and keeps its memory bounded", () => {
    const off = new FailureLimiter(0);
    for (let i = 0; i < 50; i++) off.fail("x");
    expect(() => off.assertAllowed("x")).not.toThrow();
    const small = new FailureLimiter(5, 60_000, Date.now, 3);
    for (const k of ["a", "b", "c", "d", "e"]) small.fail(k);
    expect((small as unknown as { failures: Map<string, number[]> }).failures.size).toBeLessThanOrEqual(3);
  });
});

describe("sign-in failures", () => {
  it("locks an account after LOGIN_MAX_FAILURES wrong passwords, with Retry-After, and a right password still works before that", async () => {
    const { app } = await readyApp("open", { config: { LOGIN_MAX_FAILURES: 3 } });
    const me = agent(app);
    await me.register("victim@example.org");
    const other = agent(app);
    for (let i = 0; i < 3; i++) expect((await other.post("/api/v1/auth/login", { email: "victim@example.org", password: "wrong" })).status).toBe(403);
    const locked = await other.post("/api/v1/auth/login", { email: "Victim@Example.org", password: "correct horse battery" });
    expect(locked.status).toBe(429);
    expect(locked.headers["retry-after"]).toBe("900");
    // Somebody else is not affected.
    const third = agent(app);
    await third.register("someone@example.org");
    expect((await agent(app).post("/api/v1/auth/login", { email: "someone@example.org", password: "correct horse battery" })).status).toBe(200);
  });

  it("a success clears the count", async () => {
    const { app } = await readyApp("open", { config: { LOGIN_MAX_FAILURES: 3 } });
    await agent(app).register("ok@example.org");
    const a = agent(app);
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 2; i++) await a.post("/api/v1/auth/login", { email: "ok@example.org", password: "wrong" });
      expect((await a.post("/api/v1/auth/login", { email: "ok@example.org", password: "correct horse battery" })).status).toBe(200);
    }
  });
});

describe("headers", () => {
  it("every response has the basic security headers, and the app pages carry a content security policy", async () => {
    const dir = mkdtempSync(join(tmpdir(), "qs-web-"));
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>x</title>");
    const { app } = await readyApp("open", { webDir: dir, config: { QS_PUBLIC_URL: "https://qs.example.org" } });
    const api = await agent(app).get("/api/v1/meta");
    expect(api.headers["x-content-type-options"]).toBe("nosniff");
    expect(api.headers["x-frame-options"]).toBe("DENY");
    expect(api.headers["referrer-policy"]).toBe("no-referrer");
    expect(api.headers["strict-transport-security"]).toContain("max-age=");
    expect(api.headers["content-security-policy"]).toBeUndefined();
    const page = await agent(app).get("/projects");
    expect(page.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(page.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(page.headers["content-security-policy"]).toContain("connect-src 'self';");
    const apart = await readyApp("open", { webDir: dir, config: { QS_PUBLIC_URL: "https://qs.example.org", QS_API_URL: "https://api.example.org/api" } });
    expect((await agent(apart.app).get("/projects")).headers["content-security-policy"]).toContain("connect-src 'self' https://api.example.org;");
    const plain = await readyApp("open", { config: { QS_PUBLIC_URL: "http://localhost:8080" } });
    expect((await agent(plain.app).get("/api/v1/meta")).headers["strict-transport-security"]).toBeUndefined();
  });
});
