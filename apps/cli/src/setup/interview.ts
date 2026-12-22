// SPDX-License-Identifier: AGPL-3.0-only
import { t } from "./i18n";
import type { Kind } from "./look";

export interface MenuEntry {
  label: string;
  hint?: string;
}

export interface Heading {
  title: string;
  about?: string;
  /** Which one of how many. */
  step?: [number, number];
}

/** The bare input and output of a terminal. Tests script it. What is optional exists where somebody sits in front of it. */
export interface TerminalIo {
  out(line: string, kind?: Kind): void;
  /** One line of input. */
  line(prompt: string): Promise<string>;
  /** The same without showing what is typed. */
  hidden(prompt: string): Promise<string>;
  /** Lets another program use the terminal in between. */
  suspend<T>(run: () => T): T;
  welcome?(lines: string[]): void;
  heading?(heading: Heading): void;
  /** Choosing with the arrow keys. -1: back, where that is possible. */
  select?(entries: MenuEntry[], at: number, back?: boolean): Promise<number>;
  /** Shows that something is going on, until the returned function is called. */
  busy?(text: string): () => void;
  summary?(title: string, parts: { title: string; lines: string[] }[]): void;
  finale?(title: string, lines: string[]): void;
}

/** Waits for something with a sign of life. */
export async function busy<T>(io: TerminalIo, text: string, run: () => Promise<T> | T): Promise<T> {
  const stop = io.busy?.(text);
  try {
    return await run();
  } finally {
    stop?.();
  }
}

/** A choice outside of the questions: with the arrow keys, or typed where there are none. "" is the first entry. */
export async function menu(io: TerminalIo, prompt: string, entries: [typed: string, label: string][]): Promise<string> {
  if (!io.select) return (await io.line(prompt)).trim();
  io.out("");
  return entries[await io.select(entries.map(([, label]) => ({ label })), 0, false)]![0];
}

type Check = (value: string) => string | null | Promise<string | null>;

interface Question {
  /** Stays the same for the same question; answers are remembered under it. */
  id: string;
  q: string;
  /** Lines above the question that explain it. */
  help?: string;
}

export interface Option<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
}

interface Stored {
  value: string;
  /** What was offered as the default at that time. */
  def?: string;
}

class Back extends Error {}

/**
 * Asks questions and remembers the answers. The flow is an ordinary function that asks from top to bottom. To go back
 * or to change one part, answers are taken out and the function runs again: what is still answered passes silently,
 * the first open question is asked. So going back never loses what was entered, tokens included.
 */
export class Interview {
  private answers = new Map<string, Stored>();
  /** Former answers, offered again when the question comes back. */
  private former = new Map<string, string>();
  private results = new Map<string, { key: string; value: unknown }>();
  private trail: string[] = [];
  private sectionOf = new Map<string, string>();
  private current = "";
  /** What was said since the last question; shown only when a question follows or nothing was skipped. */
  private pending: string[] = [];
  private replaying = false;
  private heading: Heading | null = null;

  constructor(readonly io: TerminalIo) {}

  /** Runs the flow until it comes through, starting over after every step back. */
  async run<T>(flow: () => Promise<T>): Promise<T> {
    for (;;) {
      this.trail = [];
      this.pending = [];
      this.current = "";
      this.replaying = this.answers.size > 0;
      try {
        const result = await flow();
        return result;
      } catch (err) {
        if (!(err instanceof Back)) throw err;
      }
    }
  }

  /** Starts a part. Its heading appears with its first question. */
  section(id: string, title: string, about?: string, step?: [number, number]) {
    this.current = id;
    this.heading = { title, ...(about && { about }), ...(step && { step }) };
  }

  info(text: string) {
    if (this.replaying) return void this.pending.push(text);
    this.showHeading();
    this.io.out(text);
  }

  private showHeading() {
    const h = this.heading;
    this.heading = null;
    if (!h?.title) return;
    if (this.io.heading) return this.io.heading(h);
    const title = h.step ? `${t(`Step ${h.step[0]} of ${h.step[1]}`, `Schritt ${h.step[0]} von ${h.step[1]}`)}: ${h.title}` : h.title;
    this.io.out(`\n━━ ${title} ${"━".repeat(Math.max(3, 60 - title.length))}${h.about ? `\n${h.about}` : ""}`);
  }

  private flush() {
    this.showHeading();
    for (const line of this.pending) this.io.out(line);
    this.pending = [];
    this.replaying = false;
  }

  /** Takes answers back; the questions come again with the former answer as the default. */
  forget(...ids: string[]) {
    for (const id of ids) {
      const a = this.answers.get(id);
      if (a) this.former.set(id, a.value);
      this.answers.delete(id);
      this.trail = this.trail.filter((x) => x !== id);
    }
  }

  /** Opens one part again. Later parts keep their answers as long as these still fit. */
  reopen(section: string) {
    this.forget(...[...this.sectionOf].filter(([, s]) => s === section).map(([id]) => id));
  }

  /**
   * Something that takes time or must happen only once: runs again only when `key` changes. What `good` turns down is not
   * remembered, because people correct things elsewhere and then enter the same again.
   */
  async once<T>(id: string, key: unknown, run: () => Promise<T> | T, good: (value: T) => boolean = () => true): Promise<T> {
    const k = JSON.stringify(key);
    const known = this.results.get(id);
    if (known?.key === k) return known.value as T;
    const value = await busy(this.io, t("One moment ...", "Einen Moment ..."), run);
    if (good(value)) this.results.set(id, { key: k, value });
    else this.results.delete(id);
    return value;
  }

  private async put(question: Question, def: string | undefined, check: Check | undefined, read: (def: string | undefined) => Promise<string>, fits: (value: string) => boolean = () => true): Promise<string> {
    const { id, q, help } = question;
    this.sectionOf.set(id, this.current);
    const stored = this.answers.get(id);
    if (stored) {
      // An accepted suggestion follows when the suggestion changes; anything else stays if it is still valid.
      const followed = stored.value === stored.def && def !== undefined && def !== stored.def;
      if (!followed && fits(stored.value) && !(await check?.(stored.value))) {
        this.trail.push(id);
        this.pending = [];
        this.replaying = true;
        return stored.value;
      }
      if (followed) this.former.delete(id);
      else this.former.set(id, stored.value);
      this.answers.delete(id);
    }
    this.flush();
    const former = this.former.get(id);
    const offered = former !== undefined && fits(former) ? former : def;
    this.io.out("");
    if (help) this.io.out(`${help}\n`, "help");
    const [first, ...rest] = q.split("\n");
    this.io.out(first!, "question");
    if (rest.length) this.io.out(rest.join("\n"));
    for (;;) {
      const value = await read(offered);
      if (/^(<|back|zurück|zurueck)$/i.test(value)) {
        const last = this.trail.at(-1);
        if (!last) {
          this.io.out(t("This is the first question.", "Das ist die erste Frage."));
          continue;
        }
        this.forget(last);
        throw new Back();
      }
      const problem = await check?.(value);
      if (problem) {
        this.io.out(`✗ ${problem}`);
        continue;
      }
      this.answers.set(id, { value, def });
      this.trail.push(id);
      return value;
    }
  }

  ask(question: Question & { def?: string; clean?: (value: string) => string; check?: Check; optional?: boolean }): Promise<string> {
    const { def, clean = (v) => v, check, optional } = question;
    const full: Check = async (v) => (!v && !optional ? t("Please enter something.", "Bitte etwas eingeben.") : v && check ? await check(v) : null);
    return this.put(question, def, full, async (d) => clean((await this.io.line(d ? `[${d}] > ` : "> ")).trim() || d || ""));
  }

  secret(question: Question & { clean?: (value: string) => string; check?: Check; optional?: boolean }): Promise<string> {
    const { clean = (v) => v, check, optional } = question;
    const full: Check = async (v) => (!v && !optional ? t("Please enter something.", "Bitte etwas eingeben.") : v && check ? await check(v) : null);
    return this.put(question, undefined, full, async (d) => {
      const typed = (await this.io.hidden(d ? t("(hidden, Enter: as before) > ", "(unsichtbar, Enter: wie vorher) > ") : t("(hidden) > ", "(unsichtbar) > "))).trim();
      if (typed && !/^(<|back|zurück|zurueck)$/i.test(typed)) this.io.out(t(`✓ ${typed.length} characters entered`, `✓ ${typed.length} Zeichen eingegeben`));
      return clean(typed || d || "");
    });
  }

  async choose<T extends string>(question: Question & { options: Option<T>[]; def?: T }): Promise<T> {
    const { options, def } = question;
    const listed = options.map((o, i) => `  ${i + 1}) ${o.label}${o.hint ? `\n     ${o.hint}` : ""}`).join("\n");
    const at = (v?: string) => options.findIndex((o) => o.value === v) + 1;
    const { select } = this.io;
    return this.put({ ...question, q: select ? question.q : `${question.q}\n${listed}` }, def, undefined, async (d) => {
      if (select) {
        const i = await select(options, at(d) - 1);
        return i < 0 ? "<" : options[i]!.value;
      }
      for (;;) {
        const a = (await this.io.line(at(d) ? `1-${options.length} [${at(d)}] > ` : `1-${options.length} > `)).trim();
        if (/^(<|back|zurück|zurueck)$/i.test(a)) return a;
        const n = a ? Number(a) : at(d);
        if (Number.isInteger(n) && n >= 1 && n <= options.length) return options[n - 1]!.value;
        this.io.out(t(`Please enter a number from 1 to ${options.length}.`, `Bitte eine Zahl von 1 bis ${options.length} eingeben.`));
      }
    }, (v) => at(v) > 0) as Promise<T>;
  }

  async confirm(question: Question & { def: boolean }): Promise<boolean> {
    const word = (b: boolean) => (b ? "yes" : "no");
    const { select } = this.io;
    const v = await this.put(question, word(question.def), undefined, async (d) => {
      if (select) return ["yes", "no", "<"].at(await select([{ label: t("Yes", "Ja") }, { label: t("No", "Nein") }], d === "yes" ? 0 : 1))!;
      for (;;) {
        const a = (await this.io.line(d === "yes" ? t("[Y/n] > ", "[J/n] > ") : t("[y/N] > ", "[j/N] > "))).trim().toLowerCase();
        if (/^(<|back|zurück|zurueck)$/.test(a)) return a;
        if (!a) return d!;
        if (/^(y|yes|j|ja)$/.test(a)) return "yes";
        if (/^(n|no|nein)$/.test(a)) return "no";
        this.io.out(t("Please answer y or n.", "Bitte mit j oder n antworten."));
      }
    });
    return v === "yes";
  }

  /** Waits until something outside is done. */
  async pause(question: Question): Promise<void> {
    await this.put(question, "done", undefined, async () => ((await this.io.line(t("Enter to continue > ", "Weiter mit Enter > "))).trim() === "<" ? "<" : "done"));
  }
}
