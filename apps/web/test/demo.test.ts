import { describe, expect, it } from "vitest";
import { findDemo, loadDemo, removeDemo, type DemoCall } from "../../../packages/core/src/demo";

/** Just enough of the API to see what the demo makes and takes away. */
function fake() {
  const data: Record<string, { id: string; name?: string; title?: string }[]> = { areas: [], projects: [{ id: "mine", name: "My project" }], tasks: [], notes: [] };
  let n = 0;
  const call = (async (path: string, options?: { method?: string; body?: object }) => {
    const [, kind, id] = path.split("?")[0]!.split("/") as [string, string, string?];
    if (options?.method === "POST") {
      const item = { id: String(++n), ...options.body };
      data[kind]!.push(item);
      return item;
    }
    if (options?.method === "DELETE") return void (data[kind] = data[kind]!.filter((x) => x.id !== id));
    return kind === "areas" ? data.areas : { items: data[kind] };
  }) as DemoCall;
  return { data, call };
}

describe("example data", () => {
  it("is added once and removed without touching anything else", async () => {
    const { data, call } = fake();
    expect(await loadDemo(call)).toMatchObject({ projects: 3, notes: 2 });
    expect(await loadDemo(call)).toBeNull();
    expect(await removeDemo(call)).toEqual({ projects: 3, notes: 2 });
    expect(data.projects).toEqual([{ id: "mine", name: "My project" }]);
    expect(await findDemo(call)).toEqual({ projects: [], notes: [] });
  });
});
