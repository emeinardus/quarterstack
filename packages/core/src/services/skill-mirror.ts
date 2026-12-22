// SPDX-License-Identifier: AGPL-3.0-only
import { ulid, type SkillId, type UserId } from "../domain/ids";
import type { Skill, SkillFile, SkillFileRef, SkillSummary, SkillVersion } from "../domain/skill";
import { DomainError, notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { SkillRepository } from "../ports/repositories";
import { MAX_INDEXED_BODY, type SearchIndex } from "../ports/search";
import { MAX_SKILL_VERSIONS, sha256, SKILL_FILE, textOf, type SkillCheck, type SkillIssue } from "./skill-format";

export interface SaveResult {
  skill: SkillSummary;
  /** False when nothing differed from the current version, so no version was added. */
  changed: boolean;
  created: boolean;
  issues: SkillIssue[];
}

/** Plain code-unit order, the same on every database and in every language setting. */
export const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * The working copy of the skills in the database: what search, reviews and the web app read. It decides nothing;
 * the repository behind it does (see SkillStorageService).
 */
export class SkillMirror {
  constructor(
    readonly skills: SkillRepository,
    private readonly clock: Clock,
    private readonly index?: SearchIndex,
  ) {}

  async summary(owner: UserId, id: SkillId): Promise<SkillSummary> {
    const s = await this.skills.findSummary(owner, id);
    if (!s) throw notFound("skill");
    return s;
  }

  async version(owner: UserId, skill: Skill, number?: number): Promise<SkillVersion> {
    const v = await this.skills.getVersion(owner, skill.id, number ?? skill.version);
    if (!v) throw notFound("version");
    return v;
  }

  async content(owner: UserId, ref: SkillFileRef): Promise<Uint8Array> {
    const data = await this.skills.readContent(owner, ref.sha256);
    if (!data) throw new DomainError("upstream", `the stored content of ${ref.path} is missing`);
    return data;
  }

  async load(owner: UserId, v: SkillVersion): Promise<SkillFile[]> {
    return Promise.all([...v.files].sort(byPath).map(async (ref) => ({ path: ref.path, data: await this.content(owner, ref) })));
  }

  /** Whether the current version holds exactly these files. */
  async isCurrent(owner: UserId, skill: Skill, files: SkillFile[]): Promise<boolean> {
    const current = await this.skills.getVersion(owner, skill.id, skill.version);
    const now = new Map(files.map((f) => [f.path, sha256(f.data)]));
    return !!current && current.files.length === files.length && current.files.every((f) => now.get(f.path) === f.sha256);
  }

  /** Adds a version (or the skill) unless nothing changed. */
  async store(owner: UserId, existing: Skill | null, files: SkillFile[], check: SkillCheck, label: string, path: string | null): Promise<SaveResult> {
    if (existing && (await this.isCurrent(owner, existing, files))) {
      if (path !== null && path !== existing.path) await this.skills.setPath(owner, existing.id, path);
      return { skill: await this.summary(owner, existing.id), changed: false, created: false, issues: check.issues };
    }
    const refs: SkillFileRef[] = files.map((f) => ({ path: f.path, sha256: sha256(f.data), size: f.data.length })).sort(byPath);
    const now = this.clock.now();
    const number = (existing?.version ?? 0) + 1;
    const skill: Skill = existing
      ? { ...existing, name: check.name!, description: check.description!, version: number, path: path ?? existing.path, updatedAt: now }
      : { id: ulid(now.getTime()) as SkillId, ownerId: owner, name: check.name!, description: check.description!, version: 1, path, createdAt: now, updatedAt: now };
    const version: SkillVersion = { skillId: skill.id, number, name: skill.name, description: skill.description, label, createdAt: now, files: refs };
    const contents = new Map(files.map((f) => [sha256(f.data), f.data]));
    await this.skills.saveVersion(skill, version, contents, MAX_SKILL_VERSIONS);
    const main = textOf(files.find((f) => f.path === SKILL_FILE)!.data) ?? "";
    await this.index?.upsert(owner, { kind: "skill", id: skill.id, title: skill.name, body: `${skill.description}\n${main}`.slice(0, MAX_INDEXED_BODY) });
    return { skill: await this.summary(owner, skill.id), changed: true, created: !existing, issues: check.issues };
  }

  async remove(owner: UserId, id: SkillId): Promise<void> {
    await this.skills.delete(owner, id);
    await this.index?.remove(owner, "skill", id);
  }
}
