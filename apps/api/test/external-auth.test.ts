import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { configSchema, generateInstanceSecrets } from "@quarterstack/config";
import { createDb, migrateToLatest } from "@quarterstack/db";
import type { ExternalIdentity, PasswordHasher } from "@quarterstack/core";
import { createApp } from "../src/create-app";
import { createLogger } from "../src/logger";
import { setupCodeOf } from "./helpers";
import { GitHubLoginProvider, OidcLoginProvider, type LoginProvider } from "../src/auth/login-providers";

const fakeHasher: PasswordHasher = { hash: async (p) => `plain:${p}`, verify: async (h, p) => h === `plain:${p}` };

/** Pretends to be an identity provider: the "authorization URL" points straight back to our callback. */
class FakeProvider implements LoginProvider {
  readonly id = "oidc";
  readonly label = "Company SSO";
  constructor(public identity: ExternalIdentity) {}
  async authorizationUrl({ state, redirectUri }: { state: string; redirectUri: string }) {
    return `${redirectUri}?code=abc&state=${state}`;
  }
  async callback({ callbackUrl, state }: { callbackUrl: URL; state: string }) {
    if (callbackUrl.searchParams.get("state") !== state) throw new Error("state mismatch");
    return this.identity;
  }
}

let app: INestApplication | null = null;
afterEach(async () => app?.close());

async function build(env: Record<string, string>, providers: LoginProvider[]) {
  const db = createDb("sqlite::memory:");
  await migrateToLatest(db);
  const config = configSchema.parse({ QS_PUBLIC_URL: "http://localhost:5173", QS_API_URL: "http://localhost:8080/api", DATABASE_URL: "sqlite::memory:", ...generateInstanceSecrets(), ...env });
  app = await createApp({ runtime: { mode: "ready", config, db, envFile: "none", webDir: null }, logger: createLogger("silent" as "info"), hasher: fakeHasher, loginProviders: providers });
  await app.init();
  return app;
}

async function signIn(a: ReturnType<typeof request.agent>, code = "") {
  const start = await a.get(`/api/v1/auth/oidc/start?redirect=http://localhost:5173/projects&code=${code}`).expect(302);
  const cb = new URL(start.headers.location!);
  return a.get(cb.pathname + cb.search).expect(302);
}

describe("OpenID Connect discovery", () => {
  it("works with an http issuer, and an unreachable one leads back to the sign-in page", async () => {
    const { createServer } = await import("node:http");
    const idp = createServer((_q, r) => {
      const issuer = `http://127.0.0.1:${(idp.address() as { port: number }).port}`;
      r.setHeader("content-type", "application/json");
      r.end(JSON.stringify({ issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, response_types_supported: ["code"], subject_types_supported: ["public"], id_token_signing_alg_values_supported: ["RS256"] }));
    });
    await new Promise<void>((r) => idp.listen(0, "127.0.0.1", r));
    const issuer = `http://127.0.0.1:${(idp.address() as { port: number }).port}`;
    const make = async () => (await build({ AUTH_METHODS: "local,oidc", OIDC_ISSUER: issuer, OIDC_CLIENT_ID: "x", OIDC_CLIENT_SECRET: "y" }, [new OidcLoginProvider(issuer, "x", "y", "openid", "Company SSO")])).getHttpServer();
    const ok = await request(await make()).get("/api/v1/auth/oidc/start").expect(302);
    expect(ok.headers.location).toContain(`${issuer}/auth?`);
    await app!.close();
    await new Promise((r) => idp.close(r));
    const gone = await request(await make()).get("/api/v1/auth/oidc/start?redirect=http://localhost:5173/").expect(302);
    expect(gone.headers.location).toMatch(/^http:\/\/localhost:5173\/\?login_error=Company\+SSO\+could/);
  });
});

describe("external sign-in", () => {
  it("creates the first account through the provider and returns to the web app", async () => {
    const provider = new FakeProvider({ provider: "oidc", subject: "u-1", email: "Ana@Example.org", emailVerified: true, name: "Ana" });
    const a = request.agent((await build({ AUTH_METHODS: "oidc", OIDC_ISSUER: "https://id.example.org", OIDC_CLIENT_ID: "x", OIDC_CLIENT_SECRET: "y" }, [provider])).getHttpServer());

    const status = await a.get("/api/v1/auth/status").expect(200);
    expect(status.body.methods).toEqual([{ id: "oidc", label: "Company SSO" }]);

    const done = await signIn(a, setupCodeOf(app!));
    expect(done.headers.location).toBe("http://localhost:5173/projects?login=ok");
    const me = await a.get("/api/v1/me").expect(200);
    expect(me.body).toMatchObject({ email: "ana@example.org", role: "admin" });

    // Local sign-in is off in this configuration.
    await request(app!.getHttpServer()).post("/api/v1/auth/login").send({ email: "ana@example.org", password: "whatever-long" }).expect(403);
  });

  it("refuses unknown people when sign-up is closed and never redirects to foreign sites", async () => {
    const provider = new FakeProvider({ provider: "oidc", subject: "u-2", email: "eve@example.org", emailVerified: true, name: "Eve" });
    const server = (await build({ AUTH_METHODS: "local,oidc", OIDC_ISSUER: "https://id.example.org", OIDC_CLIENT_ID: "x", OIDC_CLIENT_SECRET: "y", SIGNUP_MODE: "closed" }, [provider])).getHttpServer();
    const a = request.agent(server);
    const start = await a.get("/api/v1/auth/oidc/start?redirect=https://evil.example.com/").expect(302);
    const cb = new URL(start.headers.location!);
    const done = await a.get(cb.pathname + cb.search).expect(302);
    expect(done.headers.location).toMatch(/^http:\/\/localhost:5173\/\?login_error=/);
    await a.get("/api/v1/me").expect(401);
  });

  it("links a provider to an existing account with the same verified e-mail", async () => {
    const provider = new FakeProvider({ provider: "oidc", subject: "u-3", email: "bob@example.org", emailVerified: true, name: "Bob" });
    const server = (await build({ AUTH_METHODS: "local,oidc", OIDC_ISSUER: "https://id.example.org", OIDC_CLIENT_ID: "x", OIDC_CLIENT_SECRET: "y" }, [provider])).getHttpServer();
    const local = await request(server).post("/api/v1/auth/register").send({ email: "bob@example.org", name: "Bob", password: "correct horse battery", setupCode: setupCodeOf(app!) }).expect(201);
    const a = request.agent(server);
    await signIn(a);
    expect((await a.get("/api/v1/me").expect(200)).body.id).toBe(local.body.user.id);

    // An unverified e-mail must not take over an account.
    provider.identity = { provider: "oidc", subject: "u-4", email: "bob@example.org", emailVerified: false, name: "Mallory" };
    const b = request.agent(server);
    const done = await signIn(b);
    expect(done.headers.location).toContain("login_error");
  });

  it("rejects a callback without the signed flow cookie", async () => {
    const provider = new FakeProvider({ provider: "oidc", subject: "u-5", email: "x@example.org", emailVerified: true, name: "X" });
    const server = (await build({ AUTH_METHODS: "oidc", OIDC_ISSUER: "https://id.example.org", OIDC_CLIENT_ID: "x", OIDC_CLIENT_SECRET: "y" }, [provider])).getHttpServer();
    const r = await request(server).get("/api/v1/auth/oidc/callback?code=abc&state=forged").expect(302);
    expect(r.headers.location).toContain("login_error");
  });
});

describe("GitHubLoginProvider", () => {
  it("uses the primary verified e-mail", async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      const body = url.includes("access_token")
        ? { access_token: "t" }
        : url.endsWith("/user")
          ? { id: 42, login: "octo", name: null }
          : [{ email: "old@example.org", primary: false, verified: true }, { email: "octo@example.org", primary: true, verified: true }];
      return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const gh = new GitHubLoginProvider("id", "secret", fake);
    const url = new URL(await gh.authorizationUrl({ state: "s1", codeVerifier: "v", redirectUri: "https://api.example.org/api/v1/auth/github/callback" }));
    expect(url.searchParams.get("scope")).toBe("read:user user:email");
    const identity = await gh.callback({ callbackUrl: new URL("https://api.example.org/cb?code=c&state=s1"), state: "s1", codeVerifier: "v", redirectUri: "x" });
    expect(identity).toEqual({ provider: "github", subject: "42", email: "octo@example.org", emailVerified: true, name: "octo" });
    await expect(gh.callback({ callbackUrl: new URL("https://api.example.org/cb?code=c&state=other"), state: "s1", codeVerifier: "v", redirectUri: "x" })).rejects.toThrow("state mismatch");
  });
});
