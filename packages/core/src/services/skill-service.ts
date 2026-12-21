// SPDX-License-Identifier: AGPL-3.0-only
import type { ProjectId, SkillId, UserId } from "../domain/ids";
import { ulid } from "../domain/ids";
import type { Skill, SkillFile, SkillFileRef, SkillSummary, SkillVersion } from "../domain/skill";
import { DomainError, invalid, notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { ProjectRepository, SkillRepository } from "../ports/repositories";
import { MAX_INDEXED_BODY, type SearchIndex } from "../ports/search";
import { readSkillZip, writeSkillZip } from "./skill-archive";
import {
  checkSkill,
  lineDiff,
  MAX_SKILL_VERSIONS,
  renameInSkillMd,
  sha256,
  SKILL_FILE,
  skillTemplate,
  textOf,
  type DiffLine,
  type SkillIssue,
} from "./skill-format";

export interface SkillDetail {
  skill: SkillSummary;
  files: { path: string; size: number; text: boolean }[];
  issues: SkillIssue[];
}

export interface FileContent {
  path: string;
  size: number;
  /** UTF-8 text, or null for a binary file. */
  text: string | null;
  base64: string | null;
}

export interface SaveResult {
  skill: SkillSummary;
  /** False when nothing differed from the current version, so no version was added. */
  changed: boolean;
  created: boolean;
  issues: SkillIssue[];
}

export interface FileChange {
  path: string;
  status: "added" | "removed" | "changed" | "same";
  sizeBefore: number | null;
  sizeAfter: number | null;
}

/** Plain code-unit order, the same on every database and in every language setting. */
const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** Skills as folders with a SKILL.md, versioned on every change. Nothing in a skill is ever executed here. */
export class SkillService {
  constructor(
    private readonly skills: SkillRepository,
    private readonly projects: ProjectRepository,
    private readonly clock: Clock,
    private readonly index?: SearchIndex,
  ) {}

  list(owner: UserId, filter: { projectId?: ProjectId } = {}) {
    return this.skills.list(owner, filter);
  }

  async get(owner: UserId, id: SkillId, version?: number): Promise<SkillDetail> {
    const skill = await this.summary(owner, id);
    const v = await this.version(owner, skill, version);
    const files = await this.load(owner, v);
    return { skill, files: files.map((f) => ({ path: f.path, size: f.data.length, text: textOf(f.data) !== null })).sort(byPath), issues: checkSkill(files).issues };
  }

  async readFile(owner: UserId, id: SkillId, path: string, version?: number): Promise<FileContent> {
    const skill = await this.summary(owner, id);
    const v = await this.version(owner, skill, version);
    const ref = v.files.find((f) => f.path === path);
    if (!ref) throw notFound("file");
    const data = await this.content(owner, ref);
    const text = textOf(data);
    return { path, size: data.length, text, base64: text === null ? Buffer.from(data).toString("base64") : null };
  }

  /** A new skill from a name and a description, with a starting SKILL.md. */
  createFromTemplate(owner: UserId, input: { name: string; description: string }): Promise<SaveResult> {
    return this.push(owner, [{ path: SKILL_FILE, data: Buffer.from(skillTemplate(input.name.trim(), input.description.trim())) }], { replace: false, label: "created" });
  }

  /**
   * Creates the skill described by these files, or with `replace` adds a version to the skill of the same name
   * so that its folder afterwards holds exactly these files. This is what import, push and create use.
   */
  async push(owner: UserId, files: SkillFile[], options: { replace: boolean; label?: string }): Promise<SaveResult> {
    const check = this.mustBeValid(files);
    const name = check.name!;
    const existing = await this.skills.findByName(owner, name);
    if (existing && !options.replace) throw new DomainError("conflict", `you already have a skill called ${name}`);
    return this.store(owner, existing, files, check, options.label ?? (existing ? "imported" : "created"));
  }

  /** Changes files of a skill: `put` adds or replaces, `remove` deletes. A change that alters nothing adds no version. */
  async save(owner: UserId, id: SkillId, changes: { put?: SkillFile[]; remove?: string[]; label?: string }): Promise<SaveResult> {
    const skill = await this.summary(owner, id);
    const current = await this.load(owner, await this.version(owner, skill));
    const byPath = new Map(current.map((f) => [f.path, f]));
    for (const p of changes.remove ?? []) {
      if (!byPath.delete(p)) throw notFound(`file ${p}`);
    }
    for (const f of changes.put ?? []) byPath.set(f.path, f);
    const files = [...byPath.values()];
    const check = this.mustBeValid(files);
    const clash = await this.skills.findByName(owner, check.name!);
    if (clash && clash.id !== id) throw new DomainError("conflict", `you already have a skill called ${check.name}`);
    return this.store(owner, skill, files, check, changes.label?.trim().slice(0, 200) || "edited");
  }

  async duplicate(owner: UserId, id: SkillId, newName: string): Promise<SaveResult> {
    const skill = await this.summary(owner, id);
    const files = await this.load(owner, await this.version(owner, skill));
    const main = files.find((f) => f.path === SKILL_FILE)!;
    const renamed = renameInSkillMd(textOf(main.data) ?? "", newName.trim());
    if (renamed === null) throw invalid("name", "the name line in SKILL.md could not be found");
    return this.push(owner, files.map((f) => (f === main ? { path: f.path, data: Buffer.from(renamed) } : f)), { replace: false, label: `copy of ${skill.name}` });
  }

  async delete(owner: UserId, id: SkillId): Promise<void> {
    await this.summary(owner, id);
    await this.skills.delete(owner, id);
    await this.index?.remove(owner, "skill", id);
  }

  async versions(owner: UserId, id: SkillId) {
    await this.summary(owner, id);
    return (await this.skills.listVersions(owner, id)).map((v) => ({ number: v.number, name: v.name, description: v.description, label: v.label, createdAt: v.createdAt, fileCount: v.files.length, totalSize: v.files.reduce((n, f) => n + f.size, 0) }));
  }

  /** What differs between two versions, file by file. */
  async compare(owner: UserId, id: SkillId, from: number, to: number): Promise<FileChange[]> {
    const skill = await this.summary(owner, id);
    const a = new Map((await this.version(owner, skill, from)).files.map((f) => [f.path, f]));
    const b = new Map((await this.version(owner, skill, to)).files.map((f) => [f.path, f]));
    return [...new Set([...a.keys(), ...b.keys()])].sort().map((path) => {
      const x = a.get(path);
      const y = b.get(path);
      return { path, status: !x ? "added" : !y ? "removed" : x.sha256 === y.sha256 ? "same" : "changed", sizeBefore: x?.size ?? null, sizeAfter: y?.size ?? null };
    });
  }

  /** The lines that differ in one file between two versions. Binary files cannot be shown. */
  async diffFile(owner: UserId, id: SkillId, path: string, from: number, to: number): Promise<{ binary: boolean; lines: DiffLine[] }> {
    const skill = await this.summary(owner, id);
    const read = async (n: number) => {
      const ref = (await this.version(owner, skill, n)).files.find((f) => f.path === path);
      return ref ? textOf(await this.content(owner, ref)) : "";
    };
    const [before, after] = [await read(from), await read(to)];
    if (before === null || after === null) return { binary: true, lines: [] };
    return { binary: false, lines: lineDiff(before, after) };
  }

  /** Makes an earlier version the current one again, as a new version; the history stays. */
  async restore(owner: UserId, id: SkillId, number: number): Promise<SaveResult> {
    const skill = await this.summary(owner, id);
    const files = await this.load(owner, await this.version(owner, skill, number));
    const check = this.mustBeValid(files);
    const clash = await this.skills.findByName(owner, check.name!);
    if (clash && clash.id !== id) throw new DomainError("conflict", `you already have another skill called ${check.name}`);
    return this.store(owner, skill, files, check, `restored from ${number}`);
  }

  /** Every file with its content, for the command line. Binary files come as base64. */
  async bundle(owner: UserId, id: SkillId, version?: number) {
    const skill = await this.summary(owner, id);
    const v = await this.version(owner, skill, version);
    const files = await this.load(owner, v);
    return {
      name: v.name,
      description: v.description,
      version: v.number,
      files: files.map((f) => {
        const text = textOf(f.data);
        return { path: f.path, size: f.data.length, encoding: text === null ? ("base64" as const) : ("utf8" as const), content: text ?? Buffer.from(f.data).toString("base64") };
      }),
    };
  }

  async exportZip(owner: UserId, id: SkillId, version?: number): Promise<{ filename: string; data: Uint8Array }> {
    const skill = await this.summary(owner, id);
    const v = await this.version(owner, skill, version);
    return { filename: `${v.name}.zip`, data: writeSkillZip(v.name, await this.load(owner, v), v.createdAt) };
  }

  importZip(owner: UserId, data: Uint8Array, options: { replace: boolean }): Promise<SaveResult> {
    return this.push(owner, readSkillZip(data), { replace: options.replace, label: "imported" });
  }

  /** Which projects a skill belongs to, e.g. to pick it as a review skill. Only your own projects count. */
  async setProjects(owner: UserId, id: SkillId, projectIds: ProjectId[]): Promise<SkillSummary> {
    await this.summary(owner, id);
    const unique = [...new Set(projectIds)];
    if (unique.length > 200) throw invalid("projectIds", "at most 200 projects");
    for (const p of unique) if (!(await this.projects.findById(owner, p))) throw notFound("project");
    await this.skills.setProjects(owner, id, unique);
    return this.summary(owner, id);
  }

  /** Reports problems of a folder without saving anything. */
  validate(files: SkillFile[]) {
    return checkSkill(files);
  }

  // --- internals ---

  private mustBeValid(files: SkillFile[]) {
    const check = checkSkill(files);
    const errors = check.issues.filter((i) => i.level === "error");
    if (errors.length > 0) {
      throw new DomainError("validation", errors[0]!.message, errors.slice(0, 20).map((e) => ({ field: e.path ?? "skill", message: e.message })));
    }
    return check;
  }

  private async store(owner: UserId, existing: Skill | null, files: SkillFile[], check: { name: string | null; description: string | null; issues: SkillIssue[] }, label: string): Promise<SaveResult> {
    const refs: SkillFileRef[] = files.map((f) => ({ path: f.path, sha256: sha256(f.data), size: f.data.length })).sort(byPath);
    if (existing) {
      const current = await this.skills.getVersion(owner, existing.id, existing.version);
      const now = new Map(refs.map((f) => [f.path, f.sha256]));
      const same = current && current.files.length === refs.length && current.files.every((f) => now.get(f.path) === f.sha256);
      if (same) return { skill: await this.summary(owner, existing.id), changed: false, created: false, issues: check.issues };
    }
    const now = this.clock.now();
    const number = (existing?.version ?? 0) + 1;
    const skill: Skill = existing
      ? { ...existing, name: check.name!, description: check.description!, version: number, updatedAt: now }
      : { id: ulid(now.getTime()) as SkillId, ownerId: owner, name: check.name!, description: check.description!, version: 1, createdAt: now, updatedAt: now };
    const version: SkillVersion = { skillId: skill.id, number, name: skill.name, description: skill.description, label, createdAt: now, files: refs };
    const contents = new Map(files.map((f) => [sha256(f.data), f.data]));
    await this.skills.saveVersion(skill, version, contents, MAX_SKILL_VERSIONS);
    const main = textOf(files.find((f) => f.path === SKILL_FILE)!.data) ?? "";
    await this.index?.upsert(owner, { kind: "skill", id: skill.id, title: skill.name, body: `${skill.description}\n${main}`.slice(0, MAX_INDEXED_BODY) });
    return { skill: await this.summary(owner, skill.id), changed: true, created: !existing, issues: check.issues };
  }

  private async summary(owner: UserId, id: SkillId): Promise<SkillSummary> {
    const s = await this.skills.findSummary(owner, id);
    if (!s) throw notFound("skill");
    return s;
  }

  private async version(owner: UserId, skill: Skill, number?: number): Promise<SkillVersion> {
    const v = await this.skills.getVersion(owner, skill.id, number ?? skill.version);
    if (!v) throw notFound("version");
    return v;
  }

  private async content(owner: UserId, ref: SkillFileRef): Promise<Uint8Array> {
    const data = await this.skills.readContent(owner, ref.sha256);
    if (!data) throw new DomainError("upstream", `the stored content of ${ref.path} is missing`);
    return data;
  }

  private async load(owner: UserId, v: SkillVersion): Promise<SkillFile[]> {
    return Promise.all([...v.files].sort(byPath).map(async (ref) => ({ path: ref.path, data: await this.content(owner, ref) })));
  }
}
