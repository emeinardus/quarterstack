// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Patch, Post, Put, Query, Req, Res } from "@nestjs/common";
import { invalid, type GitHubConnectionId, type ProjectId, type SkillFile, type SkillId, type SkillService, type SkillStorageService } from "@quarterstack/core";
import type { Response } from "express";
import { z } from "zod";
import { currentUser, SessionOnly, TokenScope, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { SKILLS, SKILL_STORAGE } from "../tokens";

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const FileIn = z.object({ path: z.string(), content: z.string().optional(), contentBase64: z.string().optional() });
const Files = z.array(FileIn).max(100);
const Create = z.union([z.object({ name: z.string(), description: z.string() }), z.object({ files: Files })]);
const Push = z.object({ files: Files, replace: z.boolean().optional() });
const Change = z.object({ put: Files.optional(), remove: z.array(z.string()).max(100).optional(), label: z.string().optional(), base: z.number().int().min(1).optional() });
const Choose = z.object({ connectionId: z.string().min(1), fullName: z.string().max(200) });
const NewRepository = z.object({ connectionId: z.string().min(1), name: z.string().max(100), private: z.boolean().default(true), organization: z.string().max(100).nullish() });

/** A file as sent in JSON: its text, or base64 for binary content. */
function decode(f: z.infer<typeof FileIn>): SkillFile {
  if ((f.content === undefined) === (f.contentBase64 === undefined)) throw invalid(f.path, "give either content or contentBase64");
  if (f.contentBase64 !== undefined) {
    if (f.contentBase64.length % 4 !== 0 || !BASE64.test(f.contentBase64)) throw invalid(f.path, "contentBase64 is not valid base64");
    return { path: f.path, data: new Uint8Array(Buffer.from(f.contentBase64, "base64")) };
  }
  return { path: f.path, data: new Uint8Array(Buffer.from(f.content!, "utf8")) };
}

const version = (v?: string) => {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw invalid("version", "version must be a whole number from 1");
  return n;
};

/**
 * Skills: folders with a SKILL.md. Files are stored and handed out as data only; nothing in a skill is run here.
 * (Bodies of this path may be larger than elsewhere; see create-app.)
 */
@TokenScope("skills")
@Controller("api/v1/skills")
export class SkillsController {
  constructor(
    @Inject(SKILLS) private readonly skills: SkillService,
    @Inject(SKILL_STORAGE) private readonly storage: SkillStorageService,
  ) {}

  /** The repository the skills live in, or that none is chosen yet. */
  @Get("storage")
  storageStatus(@Req() req: AuthedRequest) {
    return this.storage.view(currentUser(req).id);
  }

  /** Makes a repository the place for the skills: takes over the ones in it and adds the ones that are only here. */
  @Post("storage")
  @SessionOnly()
  @HttpCode(200)
  chooseRepository(@Req() req: AuthedRequest, @Body() body: unknown) {
    const b = parse(Choose, body);
    return this.storage.connect(currentUser(req).id, { connectionId: b.connectionId as GitHubConnectionId, fullName: b.fullName });
  }

  /** Creates a repository on GitHub and uses it. */
  @Post("storage/repository")
  @SessionOnly()
  @HttpCode(201)
  createRepository(@Req() req: AuthedRequest, @Body() body: unknown) {
    const b = parse(NewRepository, body);
    return this.storage.createAndConnect(currentUser(req).id, { connectionId: b.connectionId as GitHubConnectionId, name: b.name, private: b.private, organization: b.organization });
  }

  /** Takes over what changed in the repository since the last time. */
  @Post("storage/sync")
  @HttpCode(200)
  syncRepository(@Req() req: AuthedRequest) {
    return this.storage.sync(currentUser(req).id);
  }

  @Get()
  async list(@Req() req: AuthedRequest, @Query("project") project?: string) {
    return { items: await this.skills.list(currentUser(req).id, { projectId: (project || undefined) as ProjectId | undefined }) };
  }

  /** From a name and a description, or from files. */
  @Post()
  @HttpCode(201)
  create(@Req() req: AuthedRequest, @Body() body: unknown) {
    const b = parse(Create, body);
    return "files" in b ? this.skills.push(currentUser(req).id, b.files.map(decode), { replace: false }) : this.skills.createFromTemplate(currentUser(req).id, b);
  }

  /** Checks files without saving them. */
  @Post("validate")
  @HttpCode(200)
  validate(@Body() body: unknown) {
    return this.skills.validate(parse(z.object({ files: Files }), body).files.map(decode));
  }

  /** Creates the skill or, with `replace` (default), adds a version to the skill of the same name. Used by `qs skills push`. */
  @Post("push")
  @HttpCode(200)
  push(@Req() req: AuthedRequest, @Body() body: unknown) {
    const b = parse(Push, body);
    return this.skills.push(currentUser(req).id, b.files.map(decode), { replace: b.replace ?? true, label: "pushed" });
  }

  /** A zip file as the request body (Content-Type: application/zip). */
  @Post("import")
  @HttpCode(201)
  importZip(@Req() req: AuthedRequest, @Body() body: unknown, @Query("replace") replace?: string) {
    if (!Buffer.isBuffer(body) || body.length === 0) throw invalid("body", "send a zip file with Content-Type: application/zip");
    return this.skills.importZip(currentUser(req).id, new Uint8Array(body), { replace: replace === "true" });
  }

  @Get(":id")
  get(@Req() req: AuthedRequest, @Param("id") id: string, @Query("version") v?: string) {
    return this.skills.get(currentUser(req).id, id as SkillId, version(v));
  }

  @Get(":id/file")
  file(@Req() req: AuthedRequest, @Param("id") id: string, @Query("path") path?: string, @Query("version") v?: string) {
    if (!path) throw invalid("path", "path is required");
    return this.skills.readFile(currentUser(req).id, id as SkillId, path, version(v));
  }

  @Patch(":id")
  save(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(Change, body);
    return this.skills.save(currentUser(req).id, id as SkillId, { put: b.put?.map(decode), remove: b.remove, label: b.label, base: b.base });
  }

  @Post(":id/duplicate")
  @HttpCode(201)
  duplicate(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.skills.duplicate(currentUser(req).id, id as SkillId, parse(z.object({ name: z.string() }), body).name);
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.skills.delete(currentUser(req).id, id as SkillId);
  }

  @Get(":id/versions")
  async versions(@Req() req: AuthedRequest, @Param("id") id: string) {
    return { items: await this.skills.versions(currentUser(req).id, id as SkillId) };
  }

  @Get(":id/compare")
  async compare(@Req() req: AuthedRequest, @Param("id") id: string, @Query("from") from?: string, @Query("to") to?: string) {
    return { items: await this.skills.compare(currentUser(req).id, id as SkillId, version(from ?? "1")!, version(to ?? "1")!) };
  }

  @Get(":id/diff")
  diff(@Req() req: AuthedRequest, @Param("id") id: string, @Query("path") path?: string, @Query("from") from?: string, @Query("to") to?: string) {
    if (!path) throw invalid("path", "path is required");
    return this.skills.diffFile(currentUser(req).id, id as SkillId, path, version(from ?? "1")!, version(to ?? "1")!);
  }

  @Post(":id/restore")
  @HttpCode(200)
  restore(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.skills.restore(currentUser(req).id, id as SkillId, parse(z.object({ version: z.number().int().min(1) }), body).version);
  }

  /** Every file with its content in one answer, for the command line. */
  @Get(":id/bundle")
  bundle(@Req() req: AuthedRequest, @Param("id") id: string, @Query("version") v?: string) {
    return this.skills.bundle(currentUser(req).id, id as SkillId, version(v));
  }

  /** The skill as a zip: a folder named like the skill, with the same structure inside. Handed out as a download only. */
  @Get(":id/export")
  @Header("X-Content-Type-Options", "nosniff")
  async exportZip(@Req() req: AuthedRequest, @Param("id") id: string, @Res() res: Response, @Query("version") v?: string) {
    const zip = await this.skills.exportZip(currentUser(req).id, id as SkillId, version(v));
    res.status(200).set({ "content-type": "application/zip", "content-disposition": `attachment; filename="${zip.filename}"`, "x-content-type-options": "nosniff", "cache-control": "no-store" }).send(Buffer.from(zip.data));
  }

  @Put(":id/projects")
  setProjects(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.skills.setProjects(currentUser(req).id, id as SkillId, parse(z.object({ projectIds: z.array(z.string()).max(200) }), body).projectIds as ProjectId[]);
  }
}
