import { beforeEach, describe, expect, it, vi } from "vitest";

class Memory {
  map = new Map<string, string>();
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, v);
  removeItem = (k: string) => void this.map.delete(k);
}
const stores = new Map<string, Map<string, string>>();
const fakeCaches = {
  open: async (name: string) => {
    const m = stores.get(name) ?? stores.set(name, new Map()).get(name)!;
    return { put: async (u: string, r: Response) => void m.set(u, await r.text()), match: async (u: string) => (m.has(u) ? new Response(m.get(u)) : undefined) };
  },
  keys: async () => [...stores.keys()],
  delete: async (name: string) => stores.delete(name),
};

/** Who the server thinks is signed in; null: nobody. */
let session: string | null = null;
let net = true;
let hold: Promise<void> | null = null;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const server = async (url: string, init?: RequestInit) => {
  if (!net) throw new TypeError("offline");
  const who = session;
  if (hold) await hold;
  if (url.endsWith("/auth/status")) return json({ signedIn: !!who, user: who ? { id: who } : null, csrfToken: "t" });
  if (url.endsWith("/auth/login")) return (session = JSON.parse(init!.body as string).email as string), json({ user: { id: session }, csrfToken: "t" });
  return who ? json({ items: [`${who}'s note`] }) : json({ title: "Unauthorized" }, 401);
};

/** Loads the page anew: modules start fresh, the browser's storage stays. */
async function page() {
  vi.resetModules();
  return { ...(await import("../src/api")), ...(await import("../src/offline")) };
}
const NOTES = "/v1/notes?limit=50";

beforeEach(() => {
  stores.clear();
  session = null;
  net = true;
  hold = null;
  vi.stubGlobal("caches", fakeCaches);
  vi.stubGlobal("localStorage", new Memory());
  vi.stubGlobal("fetch", server);
});

describe("offline data belongs to one person", () => {
  async function adaReads() {
    session = "ada";
    const p = await page();
    await p.api("/api", "/v1/auth/status");
    await p.api("/api", NOTES);
    return p;
  }

  it("is there for the same person, also after a reload", async () => {
    await adaReads();
    net = false;
    const p = await page();
    expect(await p.api("/api", "/v1/auth/status")).toMatchObject({ user: { id: "ada" }, csrfToken: null });
    expect(await p.api("/api", NOTES)).toEqual({ items: ["ada's note"] });
  });

  it("is never shown to the next person when a session just ended", async () => {
    const p = await adaReads();
    session = null; // expired; nobody pressed "sign out"
    await p.api("/api", "/v1/auth/status");
    expect(JSON.stringify([...stores].map(([n, m]) => [n, ...m.values()]))).not.toContain("ada's note");
    await p.api("/api", "/v1/auth/login", { method: "POST", json: { email: "bob" } });
    net = false;
    await expect(p.api("/api", NOTES)).rejects.toThrow("did not answer");
  });

  it("is not shown when somebody else signs in without a sign-out in between", async () => {
    const p = await adaReads();
    await p.api("/api", "/v1/auth/login", { method: "POST", json: { email: "bob" } });
    net = false;
    await expect(p.api("/api", NOTES)).rejects.toThrow("did not answer");
    expect([...stores.keys()].filter((k) => k.includes("ada"))).toEqual([]);
  });

  it("an answer that arrives after signing out is not kept", async () => {
    const p = await adaReads();
    let go = () => undefined as void;
    hold = new Promise<void>((r) => (go = r));
    const late = p.api("/api", "/v1/notes/late");
    await p.forget();
    go();
    await late;
    expect(JSON.stringify([...stores].map(([, m]) => [...m.values()]))).not.toContain("ada's note");
  });

  it("another tab with somebody else's session does not mix the two", async () => {
    const ada = await adaReads();
    const bob = await page();
    await bob.api("/api", "/v1/auth/login", { method: "POST", json: { email: "bob" } });
    await ada.api("/api", "/v1/notes/other"); // the cookie is Bob's now
    expect([...stores].filter(([n]) => n.includes("ada")).flatMap(([, m]) => [...m.values()])).toEqual([]);
  });

  it("removes what earlier versions stored for everybody", async () => {
    stores.set("qs-data-v1", new Map([["/api/v1/notes", "{}"]]));
    await adaReads();
    expect(stores.has("qs-data-v1")).toBe(false);
  });

  it("a sign-out without a network is finished later", async () => {
    const p = await adaReads();
    net = false;
    await p.forget();
    p.setPendingSignOut(true);
    const again = await page();
    expect(again.pendingSignOut()).toBe(true);
    await expect(again.api("/api", "/v1/auth/status")).rejects.toThrow("did not answer");
  });
});

describe("asking for the password again", () => {
  it("repeats the request once after it was confirmed", async () => {
    const p = await page();
    let confirmed = false;
    let calls = 0;
    vi.stubGlobal("fetch", async () => (calls++, confirmed ? json({ ok: true }) : json({ title: "Confirmation required", detail: "enter your password again" }, 403)));
    p.setConfirmer(async () => (confirmed = true));
    expect(await p.api("/api", "/v1/tokens", { method: "POST", json: {} })).toEqual({ ok: true });
    expect(calls).toBe(2);
    confirmed = false;
    p.setConfirmer(async () => false);
    await expect(p.api("/api", "/v1/tokens", { method: "POST", json: {} })).rejects.toThrow("enter your password again");
  });
});
