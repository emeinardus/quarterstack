// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import type { GitHubConnection } from "../domain/github";
import type { GitHubConnectionId, UserId } from "../domain/ids";
import type { Skill, SkillFile, SkillProblem, SkillStorage } from "../domain/skill";
import { DomainError, invalid, notFound } from "../errors";
import type { Clock, Crypto } from "../ports/infrastructure";
import type { GitHubConnectionRepository, SkillStorageRepository } from "../ports/repositories";
import { BranchMoved, type HostedChange, type HostedEntry, type HostedRepo, type SkillHost } from "../ports/skill-host";
import { GitHubAccess } from "./github-access";
import { checkSkill, isArchiveJunk, MAX_SKILL_BYTES, MAX_SKILL_FILE_BYTES, MAX_SKILL_FILES, SKILL_FILE, type SkillCheck } from "./skill-format";
import type { SkillMirror } from "./skill-mirror";

/** Where new skills go while the repository has none that show another habit. */
export const SKILLS_FOLDER = "skills";
/** More skill folders than this in one repository are reported, not read. */
export const MAX_REPO_SKILLS = 200;
/** Files fetched in one go; a repository with more is not one of skills. */
const MAX_DOWNLOADS = 2000;
const PARALLEL = 8;
const FULL_NAME = /^(?!\.{1,2}\/)[A-Za-z0-9_.-]{1,100}\/(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;
const REPO_NAME = /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;
const OWNER_NAME = /^[A-Za-z0-9-]{1,39}$/;
const README = `# Skills

Skills in the Claude format, one folder each under \`${SKILLS_FOLDER}/\` with a \`SKILL.md\`. Edited here or in Quarterstack; both see the same files.
`;

/** Git's hash of a file, to tell without downloading whether the working copy has it already. */
export const gitBlobSha = (data: Uint8Array): string => createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");

/** What the API shows about the storage. */
export interface SkillStorageView {
  connected: boolean;
  storage: Omit<SkillStorage, "ownerId" | "repoId"> | null;
  /** Skills that are only in the database, from before a repository was chosen. They are copied into it on connecting. */
  unsaved: number;
}

/** The repository as one write sees it. */
export interface OpenRepo {
  /** Commits the files as the whole content of the skill's folder; returns the folder. */
  put(existing: Skill | null, name: string, files: SkillFile[], note?: string): Promise<string>;
  remove(skill: Skill): Promise<void>;
}

interface Opened {
  storage: SkillStorage;
  token: string;
  head: string;
  entries: HostedEntry[] | null;
}

const under = (folder: string) => (e: { path: string }) => e.path.startsWith(`${folder}/`);
const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const baseOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** Hidden files, junk, links and names no skill may have stay in the repository but are not part of the skill. */
const visible = (e: HostedEntry, folder: string) => {
  const rel = e.path.slice(folder.length + 1);
  return e.type === "file" && !rel.split("/").some((s) => s.startsWith(".")) && !isArchiveJunk(rel);
};

/** Folders with a SKILL.md, sorted. One inside another belongs to the outer skill. A SKILL.md at the very top has no folder to name. */
export function skillFolders(entries: Pick<HostedEntry, "path" | "type">[]): string[] {
  const all = entries.filter((e) => e.type === "file" && baseOf(e.path) === SKILL_FILE).map((e) => parentOf(e.path)).filter(Boolean).sort();
  const set = new Set(all);
  return all.filter((f) => {
    for (let p = parentOf(f); p; p = parentOf(p)) if (set.has(p)) return false;
    return true;
  });
}

/**
 * Keeps a person's skills in a Git repository of theirs. The repository is the truth: every change is a commit there
 * before the working copy follows, and what changed there meanwhile is taken over first.
 */
export class SkillStorageService {
  private readonly access: GitHubAccess;
  /** One operation per person at a time in this process; between processes the host refuses the slower commit. */
  private readonly queue = new Map<string, Promise<unknown>>();

  constructor(
    private readonly storages: SkillStorageRepository,
    private readonly connections: GitHubConnectionRepository,
    private readonly host: SkillHost,
    private readonly mirror: SkillMirror,
    crypto: Crypto,
    private readonly clock: Clock,
  ) {
    this.access = new GitHubAccess(crypto, clock);
  }

  async view(owner: UserId): Promise<SkillStorageView> {
    const [storage, skills] = await Promise.all([this.storages.find(owner), this.mirror.skills.list(owner)]);
    if (!storage) return { connected: false, storage: null, unsaved: skills.length };
    const { ownerId: _o, repoId: _r, ...shown } = storage;
    return { connected: true, storage: shown, unsaved: skills.filter((s) => s.path === null).length };
  }

  /** Makes an existing repository the storage, takes over its skills and adds the ones only Quarterstack has. */
  async connect(owner: UserId, input: { connectionId: GitHubConnectionId; fullName: string }): Promise<SkillStorageView> {
    const name = input.fullName.trim();
    if (!FULL_NAME.test(name)) throw invalid("fullName", "not a repository name (owner/name)");
    const connection = await this.connection(owner, input.connectionId);
    const repo = await this.access.call(() => this.host.getRepository(this.access.token(connection), name));
    if (!repo) throw invalid("fullName", `${name} does not exist or this account cannot see it`);
    return this.use(owner, connection, repo);
  }

  /** Creates a repository at the host and makes it the storage. */
  async createAndConnect(owner: UserId, input: { connectionId: GitHubConnectionId; name: string; private: boolean; organization?: string | null }): Promise<SkillStorageView> {
    const name = input.name.trim();
    const organization = input.organization?.trim() || null;
    if (!REPO_NAME.test(name)) throw invalid("name", "a repository name has at most 100 letters, digits, dots, hyphens and underscores");
    if (organization && !OWNER_NAME.test(organization)) throw invalid("organization", "not the name of an organization");
    const connection = await this.connection(owner, input.connectionId);
    const target = organization && organization.toLowerCase() !== connection.login.toLowerCase() ? organization : null;
    const repo = await this.access.call(() => this.host.createRepository(this.access.token(connection), { organization: target, name, private: input.private, description: "Skills, managed with Quarterstack" }));
    return this.use(owner, connection, repo);
  }

  /** Takes over what changed in the repository. A failure is remembered for the page and thrown. */
  async sync(owner: UserId): Promise<SkillStorageView> {
    await this.exclusive(owner, () => this.retrying(() => this.open(owner)));
    return this.view(owner);
  }

  /** Runs a change against the newest state of the repository, and once more if somebody else committed in between. */
  write<T>(owner: UserId, action: (repo: OpenRepo) => Promise<T>): Promise<T> {
    return this.exclusive(owner, () =>
      this.retrying(async () => {
        const opened = await this.open(owner);
        const before = opened.head;
        const result = await action({
          put: (existing, name, files, note) => this.put(opened, existing, name, files, note),
          remove: (skill) => this.removeFolder(opened, skill),
        });
        // Last, so that a crash before this point only means that the next reading compares everything once more.
        if (opened.head !== before) await this.storages.patch(owner, { commit: opened.head, checkedAt: this.clock.now() });
        return result;
      }),
    );
  }

  // --- internals ---

  private async use(owner: UserId, connection: GitHubConnection, repo: HostedRepo): Promise<SkillStorageView> {
    if (repo.archived) throw invalid("fullName", `${repo.fullName} is archived and cannot be changed`);
    if (!repo.canWrite) throw invalid("fullName", `this account may not write to ${repo.fullName}`);
    await this.exclusive(owner, async () => {
      const before = await this.storages.find(owner);
      // Skills of another repository are new to this one; they move along. The old repository stays as it is.
      if (before?.repoId !== repo.id) await this.mirror.skills.clearPaths(owner);
      await this.storages.save({
        ownerId: owner,
        provider: "github",
        connectionId: connection.id,
        repoId: repo.id,
        fullName: repo.fullName,
        branch: repo.defaultBranch,
        private: repo.private,
        url: repo.url,
        commit: null,
        checkedAt: null,
        error: null,
        problems: [],
        createdAt: this.clock.now(),
      });
      await this.retrying(() => this.open(owner));
    });
    return this.view(owner);
  }

  private async connection(owner: UserId, id: GitHubConnectionId): Promise<GitHubConnection> {
    const c = await this.connections.findById(owner, id);
    if (!c) throw notFound("GitHub connection");
    return c;
  }

  /** Errors of the host leave in words that are safe to show; "somebody else was faster" goes to whoever retries. */
  private async call<T>(run: () => Promise<T>): Promise<T> {
    let moved: BranchMoved | null = null;
    try {
      return await this.access.call(async () => {
        try {
          return await run();
        } catch (err) {
          if (err instanceof BranchMoved) moved = err;
          throw err;
        }
      });
    } catch (err) {
      throw moved ?? err;
    }
  }

  private async exclusive<T>(owner: UserId, run: () => Promise<T>): Promise<T> {
    const previous = this.queue.get(owner) ?? Promise.resolve();
    const mine = previous.catch(() => undefined).then(run);
    this.queue.set(owner, mine);
    try {
      return await mine;
    } finally {
      if (this.queue.get(owner) === mine) this.queue.delete(owner);
    }
  }

  private async retrying<T>(run: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await run();
      } catch (err) {
        if (!(err instanceof BranchMoved)) throw err;
        if (attempt >= 3) throw new DomainError("conflict", "the repository keeps changing right now, try again in a moment");
      }
    }
  }

  /** Brings the working copy up to date and hands out the repository in that state. */
  private async open(owner: UserId): Promise<Opened> {
    const storage = await this.storages.find(owner);
    if (!storage) throw new DomainError("conflict", "choose a repository for your skills first (web app: Skills)");
    try {
      const token = this.access.token(await this.connection(owner, storage.connectionId));
      return await this.call(async () => {
        const head = (await this.host.head(token, storage.fullName, storage.branch)) ?? (await this.host.initialise(token, storage.fullName, { path: "README.md", data: Buffer.from(README) }, "Start the skills repository"));
        const opened: Opened = { storage, token, head, entries: null };
        const known = head === storage.commit;
        const problems = known ? storage.problems : await this.takeOver(opened);
        await this.addUnsaved(opened);
        if (!known || opened.head !== head || storage.error) await this.storages.patch(owner, { commit: opened.head, problems, error: null, checkedAt: this.clock.now() });
        else await this.storages.patch(owner, { checkedAt: this.clock.now() });
        return opened;
      });
    } catch (err) {
      if (err instanceof DomainError) await this.storages.patch(owner, { error: err.message });
      throw err;
    }
  }

  private async entries(o: Opened): Promise<HostedEntry[]> {
    return (o.entries ??= await this.call(() => this.host.listFiles(o.token, o.storage.fullName, o.head)));
  }

  /** Makes the working copy hold what the repository holds. Folders that are no valid skills are reported and left alone. */
  private async takeOver(o: Opened): Promise<SkillProblem[]> {
    const owner = o.storage.ownerId;
    const entries = await this.entries(o);
    const problems: SkillProblem[] = [];
    const folders = skillFolders(entries);
    if (entries.some((e) => e.path === SKILL_FILE)) problems.push({ path: SKILL_FILE, message: "a SKILL.md at the top of the repository is ignored; put it into a folder" });
    for (const f of folders.splice(MAX_REPO_SKILLS)) problems.push({ path: f, message: `more than ${MAX_REPO_SKILLS} skills in one repository` });

    const local = await this.mirror.skills.list(owner);
    const have = new Map<string, Uint8Array>();
    for (const s of local) for (const f of await this.mirror.load(owner, await this.mirror.version(owner, s))) have.set(gitBlobSha(f.data), f.data);

    const readable: { folder: string; files: HostedEntry[] }[] = [];
    for (const folder of folders) {
      const files = entries.filter(under(folder)).filter((e) => visible(e, folder));
      const large = files.find((f) => f.size > MAX_SKILL_FILE_BYTES);
      if (files.length > MAX_SKILL_FILES) problems.push({ path: folder, message: `a skill may have at most ${MAX_SKILL_FILES} files` });
      else if (large) problems.push({ path: large.path, message: `larger than ${MAX_SKILL_FILE_BYTES / 1_048_576} MiB` });
      else if (files.reduce((n, f) => n + f.size, 0) > MAX_SKILL_BYTES) problems.push({ path: folder, message: `a skill may be at most ${MAX_SKILL_BYTES / 1_048_576} MiB` });
      else readable.push({ folder, files });
    }
    const missing = [...new Set(readable.flatMap((r) => r.files.map((f) => f.sha)).filter((sha) => !have.has(sha)))];
    if (missing.length > MAX_DOWNLOADS) throw new DomainError("conflict", "this repository has too many files in its skill folders");
    for (let i = 0; i < missing.length; i += PARALLEL) {
      await Promise.all(missing.slice(i, i + PARALLEL).map(async (sha) => have.set(sha, await this.host.readFile(o.token, o.storage.fullName, sha))));
    }

    const found: { folder: string; files: SkillFile[]; check: SkillCheck }[] = [];
    for (const r of readable) {
      const files = r.files.map((f) => ({ path: f.path.slice(r.folder.length + 1), data: have.get(f.sha)! }));
      const check = checkSkill(files);
      const error = check.issues.find((i) => i.level === "error");
      const twin = found.find((f) => f.check.name === check.name);
      if (error) problems.push({ path: error.path ? `${r.folder}/${error.path}` : r.folder, message: error.message });
      else if (twin) problems.push({ path: r.folder, message: `${twin.folder} is already called ${check.name}` });
      else found.push({ folder: r.folder, files, check });
    }

    // Which skill of the working copy a folder is: the one from there, or one of the same name that has no folder (any more).
    const present = new Set(folders);
    const match = new Map<string, Skill>();
    for (const f of found) {
      const s = local.find((l) => l.path === f.folder);
      if (s) match.set(f.folder, s);
    }
    for (const f of found) {
      if (match.has(f.folder)) continue;
      const s = local.find((l) => l.name === f.check.name && (l.path === null || !present.has(l.path)));
      if (s) match.set(f.folder, s);
    }
    const kept = new Set([...match.values()].map((s) => s.id));
    const names = new Map<string, string>();
    for (const s of local) {
      // Gone from the repository, so gone here. A folder that is there but broken keeps its last good copy.
      if (s.path !== null && !present.has(s.path) && !kept.has(s.id)) await this.mirror.remove(owner, s.id);
      else names.set(s.name, s.id);
    }
    // A name may only be taken once its former holder has another one.
    let waiting = found;
    while (waiting.length > 0) {
      const next: typeof found = [];
      for (const f of waiting) {
        const existing = match.get(f.folder) ?? null;
        const holder = names.get(f.check.name!);
        if (holder !== undefined && holder !== existing?.id) {
          next.push(f);
          continue;
        }
        const saved = await this.mirror.store(owner, existing, f.files, f.check, `${o.storage.fullName}@${o.head.slice(0, 7)}`, f.folder);
        if (existing) names.delete(existing.name);
        names.set(saved.skill.name, saved.skill.id);
      }
      if (next.length === waiting.length) {
        for (const f of next) problems.push({ path: f.folder, message: `another skill is already called ${f.check.name}` });
        break;
      }
      waiting = next;
    }
    return problems.sort((a, b) => (a.path < b.path ? -1 : 1)).slice(0, 100);
  }

  /** Skills without a folder (from before the repository, or from another one) are committed together. */
  private async addUnsaved(o: Opened): Promise<void> {
    const owner = o.storage.ownerId;
    const all = await this.mirror.skills.list(owner);
    const unsaved = all.filter((s) => s.path === null);
    if (unsaved.length === 0) return;
    const entries = await this.entries(o);
    const base = this.habit(all);
    const changes: HostedChange[] = [];
    const placed: { skill: Skill; folder: string }[] = [];
    for (const skill of unsaved) {
      let folder = `${base}${skill.name}`;
      for (let n = 2; entries.some(under(folder)); n++) folder = `${base}${skill.name}-${n}`;
      const files = await this.mirror.load(owner, await this.mirror.version(owner, skill));
      changes.push(...files.map((f) => ({ path: `${folder}/${f.path}`, data: f.data })));
      placed.push({ skill, folder });
    }
    await this.commit(o, unsaved.length === 1 ? `Add skill ${unsaved[0]!.name}` : `Add ${unsaved.length} skills`, changes);
    for (const p of placed) await this.mirror.skills.setPath(owner, p.skill.id, p.folder);
  }

  /** The folder most skills of this repository are in, with a slash at the end; new ones go there too. */
  private habit(skills: Skill[]): string {
    const count = new Map<string, number>();
    for (const s of skills) if (s.path !== null) count.set(parentOf(s.path), (count.get(parentOf(s.path)) ?? 0) + 1);
    const top = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? SKILLS_FOLDER;
    return top ? `${top}/` : "";
  }

  private async put(o: Opened, existing: Skill | null, name: string, files: SkillFile[], note?: string): Promise<string> {
    const entries = await this.entries(o);
    const from = existing?.path ?? null;
    // The folder follows the name if it had the name before; a folder called something else on purpose stays.
    const to = from === null ? `${this.habit(await this.mirror.skills.list(o.storage.ownerId))}${name}` : baseOf(from) === existing!.name ? [parentOf(from), name].filter(Boolean).join("/") : from;
    if (to !== from && entries.some((e) => e.path === to || under(to)(e))) throw new DomainError("conflict", `the repository already has a folder ${to}`);

    const old = from === null ? [] : entries.filter(under(from));
    const oldAt = new Map(old.map((e) => [e.path.slice(from!.length + 1), e]));
    const changes: HostedChange[] = [];
    const paths = new Set(files.map((f) => f.path));
    for (const f of files) {
      const was = oldAt.get(f.path);
      if (was && was.type === "file" && was.sha === gitBlobSha(f.data)) {
        if (to !== from) changes.push({ path: `${to}/${f.path}`, sha: was.sha, mode: was.mode });
      } else changes.push({ path: `${to}/${f.path}`, data: f.data, ...(was?.type === "file" && { mode: was.mode }) });
    }
    for (const [rel, e] of oldAt) {
      if (to !== from) {
        // What Quarterstack does not show (hidden files, links) moves along untouched.
        if (!paths.has(rel) && !visible(e, from!)) changes.push({ path: `${to}/${rel}`, sha: e.sha, mode: e.mode });
        changes.push({ path: e.path, remove: true });
      } else if (!paths.has(rel) && visible(e, from!)) changes.push({ path: e.path, remove: true });
    }
    const title = existing ? (name === existing.name ? `Update skill ${name}` : `Rename skill ${existing.name} to ${name}`) : `Add skill ${name}`;
    await this.commit(o, note ? `${title}\n\n${note}` : title, changes);
    return to;
  }

  private async removeFolder(o: Opened, skill: Skill): Promise<void> {
    if (skill.path === null) return;
    const gone = (await this.entries(o)).filter(under(skill.path));
    await this.commit(o, `Delete skill ${skill.name}`, gone.map((e) => ({ path: e.path, remove: true as const })));
  }

  private async commit(o: Opened, message: string, changes: HostedChange[]): Promise<void> {
    if (changes.length === 0) return;
    o.head = await this.call(() => this.host.commit(o.token, o.storage.fullName, { branch: o.storage.branch, parent: o.head, message, changes }));
    o.entries = null;
  }
}
