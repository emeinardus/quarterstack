// SPDX-License-Identifier: AGPL-3.0-only
import type { PersonExport } from "@quarterstack/db";
import { strToU8, zipSync, type Zippable } from "fflate";

type Row = Record<string, unknown>;
type Language = "en" | "de";

const README: Record<Language, string> = {
  en: `Your data from Quarterstack

data.json      everything, one list per kind (projects, tasks, notes, bookmarks, snippets, days of the standup, ...)
notes/         every note as a Markdown file; opens in Obsidian, VS Code or any editor
tasks.csv      all tasks for a spreadsheet
bookmarks.csv  all bookmarks for a spreadsheet

Not included: passwords, tokens and credentials. The files of your skills are in your skills repository on GitHub.
`,
  de: `Deine Daten aus Quarterstack

data.json      alles, je Art eine Liste (Projekte, Aufgaben, Notizen, Lesezeichen, Snippets, Standup-Tage, ...)
notes/         jede Notiz als Markdown-Datei; lässt sich mit Obsidian, VS Code oder jedem Editor öffnen
tasks.csv      alle Aufgaben für eine Tabelle
bookmarks.csv  alle Lesezeichen für eine Tabelle

Nicht enthalten: Passwörter, Tokens und Zugangsdaten. Die Dateien deiner Skills liegen in deinem Skill-Repository auf GitHub.
`,
};

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** A leading = + - @ would run as a formula in a spreadsheet. */
function cell(v: unknown): string {
  const s = text(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
/** With a byte order mark, so that Excel reads umlauts. */
const csv = (head: string[], rows: unknown[][]) => strToU8("\ufeff" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n");

/** A file name every system accepts, unique in its folder. */
function fileName(title: string, used: Set<string>): string {
  const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 100) || "note";
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`;
  used.add(name.toLowerCase());
  return `${name}.md`;
}

/** One zip: a complete data file for programs, and the parts a person wants to read as ordinary files. */
export function personZip(data: PersonExport, options: { version: string; at: Date; language: Language }): Uint8Array {
  const rows = (table: keyof PersonExport): Row[] => data[table] ?? [];
  const projects = new Map(rows("projects").map((p) => [p.id, text(p.name)]));
  const tags = new Map<unknown, string[]>();
  for (const t of rows("note_tags")) tags.set(t.note_id, [...(tags.get(t.note_id) ?? []), text(t.tag)]);

  const files: Zippable = {
    "README.txt": strToU8(README[options.language].replaceAll("\n", "\r\n")),
    "data.json": strToU8(JSON.stringify({ quarterstack: "personal-export", format: 1, version: options.version, createdAt: options.at.toISOString(), ...data }, null, 2)),
    "tasks.csv": csv(
      ["project", "title", "status", "priority", "due", "description", "created", "updated"],
      rows("tasks").map((t) => [projects.get(t.project_id), t.title, t.status, t.priority, t.due_date, t.description, t.created_at, t.updated_at]),
    ),
    "bookmarks.csv": csv(["title", "url", "created"], rows("bookmarks").map((b) => [b.title, b.url, b.created_at])),
  };
  const used = new Set<string>();
  for (const n of rows("notes")) {
    const front = [
      "---",
      `title: ${JSON.stringify(text(n.title))}`,
      ...(n.project_id ? [`project: ${JSON.stringify(projects.get(n.project_id) ?? "")}`] : []),
      ...(tags.has(n.id) ? [`tags: ${JSON.stringify(tags.get(n.id))}`] : []),
      `created: ${text(n.created_at)}`,
      `updated: ${text(n.updated_at)}`,
      "---",
      "",
    ];
    files[`notes/${fileName(text(n.title), used)}`] = strToU8(`${front.join("\n")}\n${text(n.body)}\n`);
  }
  return zipSync(files, { level: 6, mtime: options.at });
}
