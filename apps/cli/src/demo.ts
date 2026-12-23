// SPDX-License-Identifier: AGPL-3.0-only
import { loadDemo, removeDemo, type DemoCall } from "@quarterstack/core";
import type { Io } from "./commands";
import { call, loadCredentials, NOT_SIGNED_IN, type SkillsDeps } from "./skills";

/** qs demo <load|remove>: fills a fresh instance with a few areas, projects, tasks and notes, or takes them out again. */
export async function demoCommand(io: Io, args: string[], deps: SkillsDeps): Promise<number> {
  const sub = args[0];
  if (sub !== "load" && sub !== "remove") {
    io.out(["Usage:", "  qs demo load     Add a few example areas, projects, tasks and notes (all named \"Demo: …\")", "  qs demo remove   Remove the example projects, tasks and notes again"].join("\n"));
    return sub === undefined || sub === "help" ? 0 : 1;
  }
  const creds = loadCredentials(deps);
  if (!creds) {
    io.err(NOT_SIGNED_IN);
    return 1;
  }
  const api: DemoCall = (path, options) => call(creds, deps, path, options);
  try {
    if (sub === "remove") {
      const gone = await removeDemo(api);
      io.out(`Removed ${gone.projects} demo project(s) with their tasks and ${gone.notes} demo note(s). Demo areas stay; they are empty and harmless.`);
      return 0;
    }
    const made = await loadDemo(api);
    if (!made) {
      io.err("The demo is already loaded. Run `qs demo remove` first.");
      return 1;
    }
    io.out(`Loaded ${made.projects} projects, ${made.tasks} tasks and ${made.notes} notes. Everything is named "Demo: …". Undo with: qs demo remove`);
    return 0;
  } catch (e) {
    io.err(`Failed: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}
