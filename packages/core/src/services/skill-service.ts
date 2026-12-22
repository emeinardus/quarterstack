// SPDX-License-Identifier: AGPL-3.0-only
import type { ProjectId, SkillId, UserId } from "../domain/ids";
import type { Skill, SkillFile, SkillSummary } from "../domain/skill";
import { DomainError, invalid, notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { ProjectRepository, SkillRepository } from "../ports/repositories";
import type { SearchIndex } from "../ports/search";
import { readSkillZip, writeSkillZip } from "./skill-archive";
import {
  checkSkill,
  lineDiff,
  renameInSkillMd,
  SKILL_FILE,
  skillTemplate,
  textOf,
  type DiffLine,
  type SkillCheck,
  type SkillIssue,
} from "./skill-format";
import { byPath, SkillMirror, type SaveResult } from "./skill-mirror";
import type { OpenRepo } from "./skill-storage-service";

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

export interface FileChange {
  path: string;
  status: "added" | "removed" | "changed" | "same";
  sizeBefore: number | null;
  sizeAfter: number | null;
}

/** What a change to the skills goes through first: the repository they are kept in. */
export interface SkillBacking {
  write<T>(owner: UserId, action: (repo: OpenRepo) => Promise<T>): Promise<T>;
}

/** Skills as folders with a SKILL.md, versioned on every change. Nothing in a skill is ever executed here. */
export class SkillService {
  constructor(
    private readonly skills: SkillRepository,
    private readonly projects: ProjectRepository,
    clock: Clock,
    index?: SearchIndex,
    /** Left out only where no repository is involved, for example in tests of the format rules. */
    private readonly backing?: SkillBacking,
  ) {
    this.mirror = new SkillMirror(skills, clock, index);
  }

  private readonly mirror: SkillMirror;

  list(owner: UserId, filter: { projectId?: ProjectId } = {}) {
    return this.skills.list(owner, filter);
  }

  async get(owner: UserId, id: SkillId, version?: number): Promise<SkillDetail> {
    const skill = await this.mirror.summary(owner, id);
    const v = await this.mirror.version(owner, skill, version);
    const files = await this.mirror.load(owner, v);
    return { skill, files: files.map((f) => ({ path: f.path, size: f.data.length, text: textOf(f.data) !== null })).sort(byPath), issues: checkSkill(files).issues };
  }

  async readFile(owner: UserId, id: SkillId, path: string, version?: number): Promise<FileContent> {
    const skill = await this.mirror.summary(owner, id);
    const v = await this.mirror.version(owner, skill, version);
    const ref = v.files.find((f) => f.path === path);
    if (!ref) throw notFound("file");
    const data = await this.mirror.content(owner, ref);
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
    return this.write(owner, async (repo) => {
      const existing = await this.skills.findByName(owner, name);
      if (existing && !options.replace) throw new DomainError("conflict", `you already have a skill called ${name}`);
      return this.store(repo, owner, existing, files, check, options.label ?? (existing ? "imported" : "created"));
    });
  }

  /**
   * Changes files of a skill: `put` adds or replaces, `remove` deletes. A change that alters nothing adds no version.
   * `base` is the version the change was made on; if the skill has moved on since, nothing is saved.
   */
  async save(owner: UserId, id: SkillId, changes: { put?: SkillFile[]; remove?: string[]; label?: string; base?: number }): Promise<SaveResult> {
    const seen = changes.base ?? (await this.mirror.summary(owner, id)).version;
    return this.write(owner, async (repo) => {
      const skill = await this.mirror.summary(owner, id);
      if (skill.version !== seen) throw new DomainError("conflict", "the skill was changed elsewhere in the meantime; reload it and make your change again");
      const current = await this.mirror.load(owner, await this.mirror.version(owner, skill));
      const byPath = new Map(current.map((f) => [f.path, f]));
      for (const p of changes.remove ?? []) {
        if (!byPath.delete(p)) throw notFound(`file ${p}`);
      }
      for (const f of changes.put ?? []) byPath.set(f.path, f);
      const files = [...byPath.values()];
      const check = this.mustBeValid(files);
      const clash = await this.skills.findByName(owner, check.name!);
      if (clash && clash.id !== id) throw new DomainError("conflict", `you already have a skill called ${check.name}`);
      const note = changes.label?.trim().slice(0, 200);
      return this.store(repo, owner, skill, files, check, note || "edited", note);
    });
  }

  async duplicate(owner: UserId, id: SkillId, newName: string): Promise<SaveResult> {
    const skill = await this.mirror.summary(owner, id);
    const files = await this.mirror.load(owner, await this.mirror.version(owner, skill));
    const main = files.find((f) => f.path === SKILL_FILE)!;
    const renamed = renameInSkillMd(textOf(main.data) ?? "", newName.trim());
    if (renamed === null) throw invalid("name", "the name line in SKILL.md could not be found");
    return this.push(owner, files.map((f) => (f === main ? { path: f.path, data: Buffer.from(renamed) } : f)), { replace: false, label: `copy of ${skill.name}` });
  }

  async delete(owner: UserId, id: SkillId): Promise<void> {
    await this.mirror.summary(owner, id);
    await this.write(owner, async (repo) => {
      const skill = await this.skills.findById(owner, id);
      if (!skill) return; // the repository no longer had it
      await repo?.remove(skill);
      await this.mirror.remove(owner, id);
    });
  }

  async versions(owner: UserId, id: SkillId) {
    await this.mirror.summary(owner, id);
    return (await this.skills.listVersions(owner, id)).map((v) => ({ number: v.number, name: v.name, description: v.description, label: v.label, createdAt: v.createdAt, fileCount: v.files.length, totalSize: v.files.reduce((n, f) => n + f.size, 0) }));
  }

  /** What differs between two versions, file by file. */
  async compare(owner: UserId, id: SkillId, from: number, to: number): Promise<FileChange[]> {
    const skill = await this.mirror.summary(owner, id);
    const a = new Map((await this.mirror.version(owner, skill, from)).files.map((f) => [f.path, f]));
    const b = new Map((await this.mirror.version(owner, skill, to)).files.map((f) => [f.path, f]));
    return [...new Set([...a.keys(), ...b.keys()])].sort().map((path) => {
      const x = a.get(path);
      const y = b.get(path);
      return { path, status: !x ? "added" : !y ? "removed" : x.sha256 === y.sha256 ? "same" : "changed", sizeBefore: x?.size ?? null, sizeAfter: y?.size ?? null };
    });
  }

  /** The lines that differ in one file between two versions. Binary files cannot be shown. */
  async diffFile(owner: UserId, id: SkillId, path: string, from: number, to: number): Promise<{ binary: boolean; lines: DiffLine[] }> {
    const skill = await this.mirror.summary(owner, id);
    const read = async (n: number) => {
      const ref = (await this.mirror.version(owner, skill, n)).files.find((f) => f.path === path);
      return ref ? textOf(await this.mirror.content(owner, ref)) : "";
    };
    const [before, after] = [await read(from), await read(to)];
    if (before === null || after === null) return { binary: true, lines: [] };
    return { binary: false, lines: lineDiff(before, after) };
  }

  /** Makes an earlier version the current one again, as a new version; the history stays. */
  async restore(owner: UserId, id: SkillId, number: number): Promise<SaveResult> {
    return this.write(owner, async (repo) => {
      const skill = await this.mirror.summary(owner, id);
      const files = await this.mirror.load(owner, await this.mirror.version(owner, skill, number));
      const check = this.mustBeValid(files);
      const clash = await this.skills.findByName(owner, check.name!);
      if (clash && clash.id !== id) throw new DomainError("conflict", `you already have another skill called ${check.name}`);
      return this.store(repo, owner, skill, files, check, `restored from ${number}`);
    });
  }

  /** Every file with its content, for the command line. Binary files come as base64. */
  async bundle(owner: UserId, id: SkillId, version?: number) {
    const skill = await this.mirror.summary(owner, id);
    const v = await this.mirror.version(owner, skill, version);
    const files = await this.mirror.load(owner, v);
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
    const skill = await this.mirror.summary(owner, id);
    const v = await this.mirror.version(owner, skill, version);
    return { filename: `${v.name}.zip`, data: writeSkillZip(v.name, await this.mirror.load(owner, v), v.createdAt) };
  }

  importZip(owner: UserId, data: Uint8Array, options: { replace: boolean }): Promise<SaveResult> {
    return this.push(owner, readSkillZip(data), { replace: options.replace, label: "imported" });
  }

  /** Which projects a skill belongs to, e.g. to pick it as a review skill. Only your own projects count. */
  async setProjects(owner: UserId, id: SkillId, projectIds: ProjectId[]): Promise<SkillSummary> {
    await this.mirror.summary(owner, id);
    const unique = [...new Set(projectIds)];
    if (unique.length > 200) throw invalid("projectIds", "at most 200 projects");
    for (const p of unique) if (!(await this.projects.findById(owner, p))) throw notFound("project");
    await this.skills.setProjects(owner, id, unique);
    return this.mirror.summary(owner, id);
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

  private write<T>(owner: UserId, action: (repo: OpenRepo | null) => Promise<T>): Promise<T> {
    return this.backing ? this.backing.write(owner, action) : action(null);
  }

  /** First the repository, then the working copy. */
  private async store(repo: OpenRepo | null, owner: UserId, existing: Skill | null, files: SkillFile[], check: SkillCheck, label: string, note?: string): Promise<SaveResult> {
    const same = existing && (await this.mirror.isCurrent(owner, existing, files));
    const path = repo && !same ? await repo.put(existing, check.name!, files, note) : null;
    return this.mirror.store(owner, existing, files, check, label, path);
  }
}
