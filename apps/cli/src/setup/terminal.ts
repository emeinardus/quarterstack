// SPDX-License-Identifier: AGPL-3.0-only
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import type { Prompt } from "./types";

/** Prompt for an interactive terminal. Secret answers are not echoed. */
export function terminalPrompt(): Prompt & { close(): void } {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  const question = (q: string) => new Promise<string>((resolve) => rl.question(q, (a) => resolve(a.trim())));

  return {
    out: (line) => console.log(line),
    async ask(q, def) {
      return (await question(def ? `${q} [${def}]: ` : `${q}: `)) || def || "";
    },
    async secret(q) {
      process.stdout.write(`${q} (hidden): `);
      muted = true;
      const a = await question("");
      muted = false;
      process.stdout.write("\n");
      return a;
    },
    async choose(q, options, def) {
      console.log(q);
      options.forEach((o, i) => console.log(`  ${i + 1}) ${o.label}`));
      const defIndex = def ? options.findIndex((o) => o.value === def) + 1 : 0;
      for (;;) {
        const a = await question(defIndex ? `Choose 1-${options.length} [${defIndex}]: ` : `Choose 1-${options.length}: `);
        const n = a ? Number(a) : defIndex;
        if (Number.isInteger(n) && n >= 1 && n <= options.length) return options[n - 1]!.value;
        const byValue = options.find((o) => o.value === a);
        if (byValue) return byValue.value;
      }
    },
    async confirm(q, def = false) {
      const a = (await question(`${q} [${def ? "Y/n" : "y/N"}]: `)).toLowerCase();
      return a ? a.startsWith("y") || a.startsWith("j") : def;
    },
    close: () => rl.close(),
  };
}
