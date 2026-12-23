// SPDX-License-Identifier: AGPL-3.0-only
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { t } from "./i18n";
import type { MenuEntry, TerminalIo } from "./interview";
import { colors, fit, large, paint, wrap } from "./look";

interface Key {
  name?: string;
  sequence?: string;
  ctrl?: boolean;
}

/** `interrupted` says what to print when somebody presses Ctrl+C. */
export function terminalIo(interrupted: () => string, env: NodeJS.ProcessEnv = process.env): TerminalIo & { close(): void } {
  const tty = !!process.stdout.isTTY && !!process.stdin.isTTY && env.TERM !== "dumb";
  const c = colors(!!process.stdout.isTTY && !env.NO_COLOR && env.TERM !== "dumb");
  const columns = () => Math.max(40, Math.min(process.stdout.columns || 80, 100));
  let muted = false;
  let spinning = false;
  const output = new Writable({
    write(chunk, _enc, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const write = (text: string) => void process.stdout.write(text);
  const rl = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 }); // no history: the up key would show a token typed before
  rl.on("SIGINT", () => {
    write(`${tty ? "\x1b[?25h" : ""}\n${interrupted()}\n`);
    process.exit(130);
  });
  const question = (q: string) => new Promise<string>((resolve) => rl.question(q, resolve));
  /** Runs without readline showing what is typed, and forgets it afterwards. */
  async function silently<T>(run: () => Promise<T>): Promise<T> {
    muted = true;
    write("\x1b[?25l");
    try {
      return await run();
    } finally {
      rl.write(null, { ctrl: true, name: "e" });
      rl.write(null, { ctrl: true, name: "u" });
      muted = false;
      write("\x1b[?25h");
    }
  }

  const plain: TerminalIo = {
    out: (line, kind) => console.log((spinning ? "\r\x1b[K" : "") + paint(tty ? fit(line, columns()) : line, c, kind)),
    line: (prompt) => question(paint(prompt, c, "prompt")),
    async hidden(prompt) {
      write(paint(prompt, c, "prompt"));
      muted = true;
      try {
        return await question("");
      } finally {
        muted = false;
        write("\n");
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
  };
  const close = () => rl.close();
  if (!tty) return { ...plain, close };

  const headline = (text: string) => write(`${(large(text, process.stdout.columns || 80) ?? [text]).map((l) => c.accent(c.bold(l))).join("\n")}\n\n`);

  return {
    ...plain,
    close,
    welcome(lines) {
      write("\x1b]0;Quarterstack\x07\x1b[2J\x1b[H\n");
      headline("Quarterstack");
      for (const line of lines) plain.out(line, "help");
    },
    heading({ title, about, step }) {
      write("\n\n");
      if (step) {
        const [n, of] = step;
        const dots = Array.from({ length: of }, (_, i) => (i < n - 1 ? c.accent("●") : i === n - 1 ? c.accent(c.bold("◉")) : c.dim("○"))).join(c.dim("──"));
        write(`${dots}   ${c.dim(t(`Step ${n} of ${of}`, `Schritt ${n} von ${of}`))}\n\n`);
      }
      headline(title);
      if (about) console.log(wrap(about, columns()).map((l) => c.dim(l)).join("\n"));
    },
    async select(entries, at, back = true) {
      const events = process.stdin;
      return silently(
        () =>
          new Promise<number>((resolve) => {
            let current = Math.max(0, at);
            let height = 0;
            const width = columns() - 6;
            const draw = () => {
              const airy = entries.some((e) => e.hint);
              const all = entries.flatMap((e, i) => [...(airy && i ? [""] : []), ...row(e, i, true)]);
              // A long list shows only the explanation of the entry one is on.
              const lines = all.length + 2 < (process.stdout.rows || 24) ? all : entries.flatMap((e, i) => row(e, i, i === current));
              lines.push("", c.dim(`  ${t("↑ ↓ choose   Enter confirm", "↑ ↓ wählen   Enter bestätigen")}${back ? t("   ← back", "   ← zurück") : ""}`));
              write(`${height ? `\x1b[${height}A` : ""}\r\x1b[J${lines.join("\n")}\n`);
              height = lines.length;
            };
            const row = ({ label, hint }: MenuEntry, i: number, explained: boolean) => {
              const here = i === current;
              const [first = "", ...rest] = wrap(label, width);
              return [
                `${here ? c.accent("  ❯ ") : "    "}${here ? c.accent(c.bold(first)) : first}`,
                ...rest.map((l) => `    ${here ? c.accent(c.bold(l)) : l}`),
                ...(hint && explained ? wrap(hint, width).map((l) => `    ${c.dim(l)}`) : []),
              ];
            };
            const done = (result: number) => {
              events.off("keypress", onKey);
              write(`\x1b[${height}A\r\x1b[J`);
              if (result >= 0) console.log(`${c.accent("  ❯")} ${entries[result]!.label}`);
              resolve(result);
            };
            const onKey = (_text: string | undefined, key: Key) => {
              const digit = Number(key.sequence);
              if (key.name === "up" || key.name === "k") current = (current + entries.length - 1) % entries.length;
              else if (key.name === "down" || key.name === "j" || key.name === "tab") current = (current + 1) % entries.length;
              else if (key.name === "home") current = 0;
              else if (key.name === "end") current = entries.length - 1;
              else if (key.name === "return" || key.name === "enter") return done(current);
              else if (back && (key.name === "left" || key.name === "escape" || key.sequence === "<")) return done(-1);
              else if (key.sequence && digit >= 1 && digit <= entries.length) current = digit - 1;
              else return;
              draw();
            };
            draw();
            events.on("keypress", onKey);
          }),
      );
    },
    busy(text) {
      const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
      const started = Date.now();
      let n = 0;
      let drawn = false;
      const was = muted;
      muted = true;
      const timer = setInterval(() => {
        const seconds = Math.round((Date.now() - started) / 1000);
        if (Date.now() - started < 200) return; // what is quick needs no spinner
        drawn = spinning = true;
        write(`\r\x1b[K${c.accent(frames[n++ % frames.length]!)} ${text}${seconds >= 5 ? c.dim(`  ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`) : ""}`);
      }, 90);
      return () => {
        clearInterval(timer);
        if (drawn) write("\r\x1b[K");
        spinning = false;
        rl.write(null, { ctrl: true, name: "e" });
        rl.write(null, { ctrl: true, name: "u" });
        muted = was;
      };
    },
    summary(title, parts) {
      const label = Math.max(...parts.map((p) => p.title.length));
      const inner = Math.min(columns(), 100) - 4;
      const rows = parts.flatMap((p, i) => {
        const texts = p.lines.flatMap((l) => wrap(l, inner - label - 3));
        return [...(i ? [""] : []), ...texts.map((l, n) => `${c.accent((n ? "" : p.title).padEnd(label))}   ${l}${" ".repeat(Math.max(0, inner - label - 3 - l.length))}`)];
      });
      write("\n\n");
      headline(title);
      write(`${c.dim(`╭${"─".repeat(inner + 2)}╮`)}\n`);
      for (const r of rows) write(`${c.dim("│")} ${r || " ".repeat(inner)} ${c.dim("│")}\n`);
      write(`${c.dim(`╰${"─".repeat(inner + 2)}╯`)}\n`);
    },
    finale(title, lines) {
      write("\n\n");
      headline(title);
      for (const line of lines) plain.out(line);
      write("\n");
    },
  };
}
