// SPDX-License-Identifier: AGPL-3.0-only
import type { ProjectId, Skill, SkillId, SkillRepository, SkillSummary, SkillVersion, UserId } from "@quarterstack/core";
import { sql, type Selectable, type Transaction } from "kysely";
import { toDate, type Db } from "../connection";
import type { Database, SkillsTable } from "../schema";

const toSkill = (r: Selectable<SkillsTable>): Skill => ({
  id: r.id as SkillId,
  ownerId: r.owner_id as UserId,
  name: r.name,
  description: r.description,
  version: r.version,
  path: r.repo_path,
  createdAt: toDate(r.created_at),
  updatedAt: toDate(r.updated_at),
});

export class SqlSkillRepository implements SkillRepository {
  constructor(private readonly db: Db) {}

  async findById(owner: UserId, id: SkillId): Promise<Skill | null> {
    const r = await this.db.kysely.selectFrom("skills").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return r ? toSkill(r) : null;
  }

  async findByName(owner: UserId, name: string): Promise<Skill | null> {
    const r = await this.db.kysely.selectFrom("skills").selectAll().where("owner_id", "=", owner).where("name", "=", name).executeTakeFirst();
    return r ? toSkill(r) : null;
  }

  async findSummary(owner: UserId, id: SkillId): Promise<SkillSummary | null> {
    return (await this.summaries(owner, { id }))[0] ?? null;
  }

  list(owner: UserId, filter: { projectId?: ProjectId } = {}): Promise<SkillSummary[]> {
    return this.summaries(owner, filter);
  }

  private async summaries(owner: UserId, filter: { id?: SkillId; projectId?: ProjectId }): Promise<SkillSummary[]> {
    const k = this.db.kysely;
    let q = k.selectFrom("skills").selectAll().where("owner_id", "=", owner);
    if (filter.id) q = q.where("id", "=", filter.id);
    if (filter.projectId) q = q.where("id", "in", k.selectFrom("skill_projects").select("skill_id").where("project_id", "=", filter.projectId));
    const rows = await q.orderBy("name").execute();
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const sizes = await k
      .selectFrom("skill_files as f")
      .innerJoin("skills as s", (j) => j.onRef("s.id", "=", "f.skill_id").onRef("s.version", "=", "f.version"))
      .select(["f.skill_id as id", sql<number>`count(*)`.as("files"), sql<number>`coalesce(sum(f.size), 0)`.as("total")])
      .where("f.skill_id", "in", ids)
      .groupBy("f.skill_id")
      .execute();
    const links = await k.selectFrom("skill_projects").select(["skill_id", "project_id"]).where("skill_id", "in", ids).execute();
    return rows.map((r) => {
      const s = sizes.find((x) => x.id === r.id);
      return { ...toSkill(r), fileCount: Number(s?.files ?? 0), totalSize: Number(s?.total ?? 0), projectIds: links.filter((l) => l.skill_id === r.id).map((l) => l.project_id as ProjectId) };
    });
  }

  async saveVersion(skill: Skill, version: SkillVersion, contents: Map<string, Uint8Array>, keep: number): Promise<void> {
    await this.db.kysely.transaction().execute(async (trx) => {
      const exists = await trx.selectFrom("skills").select("id").where("id", "=", skill.id).executeTakeFirst();
      const row = { name: skill.name, description: skill.description, version: skill.version, repo_path: skill.path, updated_at: this.db.ts(skill.updatedAt) };
      if (exists) await trx.updateTable("skills").set(row).where("id", "=", skill.id).execute();
      else await trx.insertInto("skills").values({ id: skill.id, owner_id: skill.ownerId, created_at: this.db.ts(skill.createdAt), ...row }).execute();

      for (const [sha, data] of contents) {
        await trx.insertInto("skill_contents").values({ owner_id: skill.ownerId, sha256: sha, data: Buffer.from(data).toString("base64") }).onConflict((oc) => oc.doNothing()).execute();
      }
      await trx.insertInto("skill_versions").values({ skill_id: skill.id, number: version.number, name: version.name, description: version.description, label: version.label, created_at: this.db.ts(version.createdAt) }).execute();
      if (version.files.length > 0) {
        await trx.insertInto("skill_files").values(version.files.map((f) => ({ skill_id: skill.id, version: version.number, path: f.path, sha256: f.sha256, size: f.size }))).execute();
      }
      const oldest = version.number - keep;
      if (oldest > 0) {
        await trx.deleteFrom("skill_files").where("skill_id", "=", skill.id).where("version", "<=", oldest).execute();
        await trx.deleteFrom("skill_versions").where("skill_id", "=", skill.id).where("number", "<=", oldest).execute();
      }
      await this.dropUnusedContents(trx, skill.ownerId);
    });
  }

  async getVersion(owner: UserId, id: SkillId, number: number): Promise<SkillVersion | null> {
    const k = this.db.kysely;
    const v = await k
      .selectFrom("skill_versions as v")
      .innerJoin("skills as s", "s.id", "v.skill_id")
      .selectAll("v")
      .where("s.owner_id", "=", owner)
      .where("v.skill_id", "=", id)
      .where("v.number", "=", number)
      .executeTakeFirst();
    if (!v) return null;
    const files = await k.selectFrom("skill_files").select(["path", "sha256", "size"]).where("skill_id", "=", id).where("version", "=", number).orderBy("path").execute();
    return { skillId: id, number, name: v.name, description: v.description, label: v.label, createdAt: toDate(v.created_at), files: files.map((f) => ({ path: f.path, sha256: f.sha256, size: Number(f.size) })) };
  }

  async listVersions(owner: UserId, id: SkillId): Promise<SkillVersion[]> {
    const k = this.db.kysely;
    const versions = await k
      .selectFrom("skill_versions as v")
      .innerJoin("skills as s", "s.id", "v.skill_id")
      .selectAll("v")
      .where("s.owner_id", "=", owner)
      .where("v.skill_id", "=", id)
      .orderBy("v.number", "desc")
      .execute();
    const files = await k.selectFrom("skill_files").select(["version", "path", "sha256", "size"]).where("skill_id", "=", id).orderBy("path").execute();
    return versions.map((v) => ({
      skillId: id,
      number: v.number,
      name: v.name,
      description: v.description,
      label: v.label,
      createdAt: toDate(v.created_at),
      files: files.filter((f) => f.version === v.number).map((f) => ({ path: f.path, sha256: f.sha256, size: Number(f.size) })),
    }));
  }

  async readContent(owner: UserId, sha256: string): Promise<Uint8Array | null> {
    const r = await this.db.kysely.selectFrom("skill_contents").select("data").where("owner_id", "=", owner).where("sha256", "=", sha256).executeTakeFirst();
    return r ? new Uint8Array(Buffer.from(r.data, "base64")) : null;
  }

  async delete(owner: UserId, id: SkillId): Promise<void> {
    await this.db.kysely.transaction().execute(async (trx) => {
      await trx.deleteFrom("skills").where("owner_id", "=", owner).where("id", "=", id).execute();
      await this.dropUnusedContents(trx, owner);
    });
  }

  async projectIds(owner: UserId, id: SkillId): Promise<ProjectId[]> {
    const rows = await this.db.kysely
      .selectFrom("skill_projects as p")
      .innerJoin("skills as s", "s.id", "p.skill_id")
      .select("p.project_id")
      .where("s.owner_id", "=", owner)
      .where("p.skill_id", "=", id)
      .execute();
    return rows.map((r) => r.project_id as ProjectId);
  }

  async setProjects(owner: UserId, id: SkillId, projectIds: ProjectId[]): Promise<void> {
    await this.db.kysely.transaction().execute(async (trx) => {
      const own = await trx.selectFrom("skills").select("id").where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
      if (!own) return;
      await trx.deleteFrom("skill_projects").where("skill_id", "=", id).execute();
      if (projectIds.length > 0) await trx.insertInto("skill_projects").values(projectIds.map((p) => ({ skill_id: id, project_id: p }))).execute();
    });
  }

  async setPath(owner: UserId, id: SkillId, path: string): Promise<void> {
    await this.db.kysely.updateTable("skills").set({ repo_path: path }).where("owner_id", "=", owner).where("id", "=", id).execute();
  }

  async clearPaths(owner: UserId): Promise<void> {
    await this.db.kysely.updateTable("skills").set({ repo_path: null }).where("owner_id", "=", owner).execute();
  }

  /** Contents that no version of any skill of this person refers to any more. */
  private async dropUnusedContents(trx: Transaction<Database>, owner: UserId): Promise<void> {
    await sql`delete from skill_contents where owner_id = ${owner} and sha256 not in (select f.sha256 from skill_files f join skills s on s.id = f.skill_id where s.owner_id = ${owner})`.execute(trx);
  }
}
