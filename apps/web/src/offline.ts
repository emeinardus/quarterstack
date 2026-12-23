// SPDX-License-Identifier: AGPL-3.0-only
// Reading and capturing without a network: the last answers are kept on the device, captures wait in a queue.

/** Only what a person reads on the go. Never settings, tokens or credentials. */
const KEEP = /^\/v1\/(meta|auth\/status|dashboard|projects|areas|tasks|notes|inbox|bookmarks|snippets)(\/|\?|$)/;
const DB = "qs-offline";
const STORE = "captures";

export const keepable = (path: string) => KEEP.test(path);

// What anybody may see on this device: how the instance is set up, and who is signed in (replaced with every answer).
const SHARED = "qs-shared-v2";
// Everything else is kept per person, so the next one to sign in cannot read it.
const DATA = "qs-data-";
const dataOf = (user: string) => `${DATA}v2-${user}`;
const isShared = (url: string) => /\/config\.json$|\/v1\/(meta|auth\/status)$/.test(url);

/** The person this page works for; empty while nobody is signed in. */
let owner = "";
const LAST = "qs.user";
const SIGN_OUT = "qs.sign-out";

function setting(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function setSetting(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // no storage
  }
}

/** Marks a point in time for `remember`: an answer counts for whoever was signed in when it was asked for. */
export const dataOwner = () => owner;

/** Call with every answer that says who is signed in. What is stored for anybody else is removed. True: it is another person than last time. */
export async function signedInAs(id: string | null): Promise<boolean> {
  owner = id ?? "";
  const other = !!id && setting(LAST) !== null && setting(LAST) !== id;
  if (id) setSetting(LAST, id);
  try {
    for (const name of await caches.keys()) if (name.startsWith(DATA) && name !== (id ? dataOf(id) : "")) await caches.delete(name);
  } catch {
    // nothing was stored
  }
  return other;
}

/** Fired when somebody else signs in in another tab: this one then shows the wrong person's page. */
export const isPersonChange = (e: StorageEvent) => e.key === LAST && !!owner && e.newValue !== owner;

/** `asked` is what `dataOwner()` said before the request. */
export async function remember(url: string, body: unknown, asked: string = owner): Promise<void> {
  const shared = isShared(url);
  // Signed out meanwhile, or another tab signed in somebody else: this answer may not be this person's.
  if (!shared && (!asked || asked !== owner || (setting(LAST) ?? asked) !== asked)) return;
  try {
    await (await caches.open(shared ? SHARED : dataOf(asked))).put(url, new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }));
  } catch {
    // no storage (private window, plain http): offline reading is simply not there
  }
}

export async function recall<T>(url: string): Promise<T | undefined> {
  const shared = isShared(url);
  if (!shared && !owner) return undefined;
  try {
    const hit = await (await caches.open(shared ? SHARED : dataOf(owner))).match(url);
    return hit ? ((await hit.json()) as T) : undefined;
  } catch {
    return undefined;
  }
}

/** On sign-out: nothing of this person stays readable on the device. Captures not yet sent stay with their owner. */
export async function forget(): Promise<void> {
  await signedInAs(null);
  setSetting(LAST, null);
  try {
    await caches.delete(SHARED);
  } catch {
    // nothing was stored
  }
}

/** A sign-out that could not reach the server: the session is ended as soon as it can be. */
export const pendingSignOut = () => setting(SIGN_OUT) !== null;
export const setPendingSignOut = (on: boolean) => setSetting(SIGN_OUT, on ? "1" : null);

export interface Queued {
  id?: number;
  userId: string;
  path: string;
  json: unknown;
}

function store<T>(mode: IDBTransactionMode, use: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const request = use(tx.objectStore(STORE));
      tx.oncomplete = () => {
        open.result.close();
        resolve(request.result);
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

export const queue = (entry: Queued) => store("readwrite", (s) => s.add(entry));
export const queued = () => store<Queued[]>("readonly", (s) => s.getAll() as IDBRequest<Queued[]>);
export const unqueue = (id: number) => store("readwrite", (s) => s.delete(id));

/** The same limit as the server's for one inbox entry. */
const INBOX_MAX = 10_000;

/** What becomes of an entry: sent; stop (no network, signed out, server trouble: later); or what replaces it. */
type Outcome = "sent" | "stop" | "keep" | Queued[];

/** The server will never take this entry as it is: its project is gone, or it is too long. */
const isRefused = (e: unknown) => {
  const status = (e as { status?: number }).status ?? 0;
  return status >= 400 && status < 500 && ![401, 403, 408, 425, 429].includes(status);
};

async function deliver(entry: Queued, post: (path: string, json: unknown) => Promise<unknown>): Promise<Outcome> {
  try {
    await post(entry.path, entry.json);
    return "sent";
  } catch (e) {
    if (!isRefused(e)) return "stop";
  }
  // Nothing written down gets lost: it goes to the inbox instead, in several entries if it is long.
  const { title, body, text } = entry.json as { title?: string; body?: string; text?: string };
  const whole = Array.from((text ?? [title, body].filter(Boolean).join("\n")).trim());
  const size = INBOX_MAX / 2; // counted in characters; the server counts an emoji twice
  if (whole.length === 0 || (entry.path === "/v1/inbox" && whole.length <= size)) return "keep";
  const parts: Queued[] = [];
  for (let i = 0; i < whole.length; i += size) parts.push({ userId: entry.userId, path: "/v1/inbox", json: { text: whole.slice(i, i + size).join("") } });
  return parts;
}

/** Only one tab at a time: every open tab notices that the network is back. */
async function alone(work: () => Promise<number>): Promise<number> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return work();
  return locks.request("qs-flush", { ifAvailable: true }, (lock) => (lock ? work() : 0));
}

let sending = false;
/** Sends what was captured offline, oldest first. An entry the server refuses does not hold up the others. */
export async function flush(userId: string, post: (path: string, json: unknown) => Promise<unknown>, box = { queue, queued, unqueue }): Promise<number> {
  if (sending) return 0;
  sending = true;
  try {
    return await alone(async () => {
      let sent = 0;
      const waiting = (await box.queued()).filter((e) => e.userId === userId);
      while (waiting.length > 0) {
        const entry = waiting.shift()!;
        const outcome = await deliver(entry, post);
        if (outcome === "stop") break;
        if (outcome === "keep") continue;
        if (outcome === "sent") sent++;
        else for (const part of outcome.reverse()) waiting.unshift({ ...part, id: Number(await box.queue(part)) });
        await box.unqueue(entry.id!);
      }
      return sent;
    });
  } catch {
    return 0; // no IndexedDB: nothing was queued
  } finally {
    sending = false;
  }
}
