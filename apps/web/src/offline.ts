// SPDX-License-Identifier: AGPL-3.0-only
// Reading and capturing without a network: the last answers are kept on the device, captures wait in a queue.

/** Only what a person reads on the go. Never settings, tokens or credentials. */
const KEEP = /^\/v1\/(meta|auth\/status|dashboard|projects|tasks|notes|inbox|bookmarks|snippets)(\/|\?|$)/;
const DATA = "qd-data-v1";
const DB = "qd-offline";
const STORE = "captures";

export const keepable = (path: string) => KEEP.test(path);

export async function remember(url: string, body: unknown): Promise<void> {
  try {
    await (await caches.open(DATA)).put(url, new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }));
  } catch {
    // no storage (private window, plain http): offline reading is simply not there
  }
}

export async function recall<T>(url: string): Promise<T | undefined> {
  try {
    const hit = await (await caches.open(DATA)).match(url);
    return hit ? ((await hit.json()) as T) : undefined;
  } catch {
    return undefined;
  }
}

/** On sign-out: nothing of this person stays readable on the device. Captures not yet sent stay with their owner. */
export async function forget(): Promise<void> {
  try {
    await caches.delete(DATA);
  } catch {
    // nothing was stored
  }
}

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

let current = "";
/** Who captures belong to. */
export const setOfflineUser = (id: string) => void (current = id);
export const offlineUser = () => current;

let sending = false;
/**
 * Sends what was captured offline, oldest first. `send` returns false to stop and keep the entry for later.
 */
export async function flush(userId: string, send: (entry: Queued) => Promise<boolean>): Promise<number> {
  if (sending) return 0;
  sending = true;
  let sent = 0;
  try {
    for (const entry of (await queued()).filter((e) => e.userId === userId)) {
      if (!(await send(entry))) break;
      await unqueue(entry.id!);
      sent++;
    }
  } catch {
    // no IndexedDB: nothing was queued
  } finally {
    sending = false;
  }
  return sent;
}
