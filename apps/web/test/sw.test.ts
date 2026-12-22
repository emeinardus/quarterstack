import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

describe("service worker", () => {
  it("keeps the page and its scripts and styles at install, so one visit is enough", async () => {
    const kept = new Set<string>();
    const cache = { addAll: async (l: string[]) => void l.forEach((u) => kept.add(u)), put: async (u: string) => void kept.add(u) };
    const on: Record<string, (e: { waitUntil: (p: Promise<unknown>) => void }) => void> = {};
    const html = '<link rel="stylesheet" href="/assets/index-a1.css"><script type="module" src="/assets/index-b2.js"></script><a href="https://x.org/assets/no.js">';
    runInNewContext(readFileSync(join(__dirname, "../public/sw.js"), "utf8"), {
      self: { addEventListener: (n: string, f: never) => (on[n] = f), skipWaiting: () => undefined },
      caches: { open: async () => cache },
      fetch: async () => new Response(html),
      URL, Promise, Error,
    });
    let done: Promise<unknown> = Promise.resolve();
    on.install!({ waitUntil: (p) => (done = p) });
    await done;
    expect([...kept].sort()).toEqual(["/", "/assets/index-a1.css", "/assets/index-b2.js", "/icon.svg", "/manifest.webmanifest"]);
  });
});
