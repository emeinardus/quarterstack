// SPDX-License-Identifier: AGPL-3.0-only
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import type { TerminalIo } from "./interview";

/** `interrupted` says what to print when somebody presses Ctrl+C. */
export function terminalIo(interrupted: () => string): TerminalIo & { close(): void } {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  rl.on("SIGINT", () => {
    process.stdout.write(`\n${interrupted()}\n`);
    process.exit(130);
  });
  const question = (q: string) => new Promise<string>((resolve) => rl.question(q, resolve));
  return {
    out: (line) => console.log(line),
    strong: (text) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[1m${text}\x1b[0m` : text),
    line: question,
    async hidden(q) {
      process.stdout.write(q);
      muted = true;
      try {
        return await question("");
      } finally {
        muted = false;
        process.stdout.write("\n");
      }
    },
    suspend(run) {
      rl.pause();
      process.stdin.setRawMode?.(false);
      try {
        return run();
      } finally {
        process.stdin.setRawMode?.(true);
        rl.resume();
      }
    },
    close: () => rl.close(),
  };
}
