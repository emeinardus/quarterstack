import { afterEach, describe, expect, it, vi } from "vitest";
import { flush, type Queued } from "../src/offline";

/** The queue of the browser, shared by all tabs. */
function box(entries: [path: string, json: unknown][]) {
  let next = 1;
  const items: Queued[] = entries.map(([path, json]) => ({ id: next++, userId: "ana", path, json }));
  return {
    items,
    queued: async () => [...items],
    queue: async (e: Queued) => (items.push({ ...e, id: next }), next++),
    unqueue: async (id: number) => void items.splice(items.findIndex((i) => i.id === id), 1),
  };
}
const refuse = (status: number) => Promise.reject(Object.assign(new Error("no"), { status }));

/** Like the server: 10,000 characters per inbox entry, and project "gone" does not exist. */
function server() {
  const got: { path: string; json: Record<string, string> }[] = [];
  const post = async (path: string, json: unknown) => {
    const j = json as Record<string, string>;
    if (path === "/v1/inbox" && j.text!.length > 10_000) return refuse(422);
    if (j.projectId === "gone") return refuse(404);
    got.push({ path, json: j });
  };
  return { got, post };
}

afterEach(() => vi.unstubAllGlobals());

describe("sending what was captured offline", () => {
  it("splits what is too long, moves what has no project to the inbox, and sends the rest", async () => {
    const long = "ä".repeat(10_050);
    const b = box([["/v1/inbox", { text: long }], ["/v1/notes", { title: "T", body: long, projectId: "gone" }], ["/v1/tasks", { title: "Buy milk", projectId: "gone" }], ["/v1/inbox", { text: "short" }]]);
    const s = server();
    await flush("ana", s.post, b);
    expect(b.items).toEqual([]);
    expect(s.got.every((g) => g.path === "/v1/inbox")).toBe(true);
    expect(s.got.map((g) => g.json.text).join("|").replaceAll("|", "")).toBe(`${long}T\n${long}Buy milkshort`);
  });

  it("leaves alone what the server refuses for good, and stops when it cannot be reached or nobody is signed in", async () => {
    const b = box([["/v1/inbox", { text: "bad" }], ["/v1/inbox", { text: "good" }]]);
    const sent: string[] = [];
    await flush("ana", async (_p, j) => ((j as { text: string }).text === "bad" ? refuse(400) : void sent.push("good")), b);
    expect(sent).toEqual(["good"]);
    expect(b.items.map((i) => i.json)).toEqual([{ text: "bad" }]);
    for (const status of [401, 403, 429, 500, 503]) {
      const calls = vi.fn(() => refuse(status));
      const two = box([["/v1/inbox", { text: "a" }], ["/v1/inbox", { text: "b" }]]);
      expect(await flush("ana", calls, two)).toBe(0);
      expect(calls).toHaveBeenCalledTimes(1);
      expect(two.items).toHaveLength(2);
    }
  });

  it("two tabs that notice the network at the same time send everything once", async () => {
    let held = false;
    vi.stubGlobal("navigator", {
      locks: {
        request: async (_n: string, _o: object, work: (lock: object | null) => unknown) => {
          if (held) return work(null);
          held = true;
          try {
            return await work({});
          } finally {
            held = false;
          }
        },
      },
    });
    const b = box([["/v1/inbox", { text: "1" }], ["/v1/inbox", { text: "2" }]]);
    const s = server();
    const tab = async () => (vi.resetModules(), (await import("../src/offline")).flush);
    const [one, two] = [await tab(), await tab()];
    await Promise.all([one("ana", s.post, b), two("ana", s.post, b)]);
    expect(s.got.map((g) => g.json.text)).toEqual(["1", "2"]);
  });
});
