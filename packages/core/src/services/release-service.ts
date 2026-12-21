// SPDX-License-Identifier: AGPL-3.0-only
import type { GitHubConnection } from "../domain/github";
import type { TrackedRepoId, UserId } from "../domain/ids";
import type { RemoteRelease, VersionSuggestion } from "../domain/release";
import { DomainError, invalid, notFound, upstream } from "../errors";
import { GitHubRepoGone, GitHubTokenRejected } from "../ports/github";
import type { Clock, Crypto } from "../ports/infrastructure";
import { GitHubTagTaken, GitHubWriteRefused, type ReleaseClient } from "../ports/releases";
import type { GitHubConnectionRepository, ReleaseActionRepository, TrackedRepoRepository } from "../ports/repositories";
import { suggestVersion } from "../release-version";
import { GitHubAccess } from "./github-access";

const RELEASE_LIST = 100;
const COMMITS_READ = 100;
const COMMITS_SHOWN = 30;
const BODY_SHOWN = 20_000;
const BODY_MAX = 100_000;
const STALE_CLAIM_MS = 2 * 60_000;
const KEEP_KEYS_MS = 7 * 24 * 3600_000;
const STATUS_CONCURRENCY = 4;
export const OVERVIEW_MAX_REPOS = 40;

export interface ReleaseView {
  id: string;
  tagName: string;
  name: string | null;
  body: string;
  draft: boolean;
  prerelease: boolean;
  targetCommitish: string;
  url: string;
  createdAt: Date;
  publishedAt: Date | null;
}

export interface RepoReleaseStatus {
  repositoryId: TrackedRepoId;
  fullName: string;
  ownerLogin: string;
  defaultBranch: string;
  private: boolean;
  archived: boolean;
  latest: ReleaseView | null;
  drafts: ReleaseView[];
  recent: ReleaseView[];
  /** Commits on the default branch since the latest release (or the latest commits when there is none). */
  commitsSince: number;
  commitsTruncated: boolean;
  commits: { sha: string; subject: string }[];
  suggestion: VersionSuggestion;
  error: string | null;
}

export interface CreateReleaseInput {
  tagName: string;
  /** Branch the tag is created on. The repository's default branch when empty. */
  targetCommitish?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  makeLatest?: boolean;
}

export interface ReleaseResult {
  release: ReleaseView;
  /** The same request had been made before; nothing new happened. */
  replayed: boolean;
}

const view = (r: RemoteRelease): ReleaseView => ({
  id: r.id,
  tagName: r.tagName,
  name: r.name,
  body: r.body.length > BODY_SHOWN ? r.body.slice(0, BODY_SHOWN) : r.body,
  draft: r.draft,
  prerelease: r.prerelease,
  targetCommitish: r.targetCommitish,
  url: r.url,
  createdAt: r.createdAt,
  publishedAt: r.publishedAt,
});

/** Tag names git accepts, kept simple. */
export function validTag(tag: string): boolean {
  return (
    /^[A-Za-z0-9][A-Za-z0-9._/+-]{0,99}$/.test(tag) &&
    !tag.includes("..") &&
    !tag.includes("//") &&
    !tag.endsWith("/") &&
    !tag.endsWith(".") &&
    !tag.endsWith(".lock")
  );
}

export function validBranch(branch: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._/+-]{0,199}$/.test(branch) && !branch.includes("..") && !branch.includes("//") && !branch.endsWith("/") && !branch.endsWith(".lock");
}

const validKey = (k: string) => /^[A-Za-z0-9._:-]{8,128}$/.test(k);

/**
 * Release overview and creation for tracked repositories. GitHub is the source of truth, so nothing is copied here.
 * Writing is limited to creating a release (as draft or published) and publishing a draft, both only when asked.
 */
export class ReleaseService {
  private readonly access: GitHubAccess;
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly connections: GitHubConnectionRepository,
    private readonly repos: TrackedRepoRepository,
    private readonly client: ReleaseClient,
    private readonly actions: ReleaseActionRepository,
    crypto: Crypto,
    private readonly clock: Clock,
  ) {
    this.access = new GitHubAccess(crypto, clock);
  }

  /** Latest release, drafts, commits since and a version suggestion for one repository. */
  async status(owner: UserId, repositoryId: TrackedRepoId): Promise<RepoReleaseStatus> {
    const { repo, token } = await this.context(owner, repositoryId);
    const base = {
      repositoryId: repo.id,
      fullName: repo.fullName,
      ownerLogin: repo.ownerLogin,
      defaultBranch: repo.defaultBranch,
      private: repo.private,
      archived: repo.archived,
    };
    const releases = await this.call(() => this.client.listReleases(token, repo.fullName, RELEASE_LIST));
    const published = releases.filter((r) => !r.draft);
    const latest = published.find((r) => !r.prerelease) ?? published[0] ?? null;
    let since = latest ? await this.call(() => this.client.commitsSince(token, repo.fullName, latest.tagName, repo.defaultBranch, COMMITS_READ)) : null;
    // A deleted tag leaves nothing to compare with: show the latest commits instead.
    since ??= await this.call(() => this.client.commitsSince(token, repo.fullName, null, repo.defaultBranch, COMMITS_READ));
    const commits = since?.commits ?? [];
    const total = since?.total ?? 0;
    return {
      ...base,
      latest: latest ? view(latest) : null,
      drafts: releases.filter((r) => r.draft).map(view),
      recent: published.slice(0, 5).map(view),
      commitsSince: total,
      commitsTruncated: total > commits.length,
      commits: commits.slice(0, COMMITS_SHOWN).map((c) => ({ sha: c.sha.slice(0, 7), subject: c.message.split("\n", 1)[0] ?? "" })),
      suggestion: suggestVersion(latest?.tagName ?? null, commits.map((c) => c.message)),
      error: null,
    };
  }

  /**
   * The status of the tracked repositories, a few at a time. A repository that fails is reported with `error`
   * instead of failing everything. `pendingOnly` leaves out repositories without new commits.
   */
  async overview(owner: UserId, filter: { connectionId?: string; ownerLogin?: string; pendingOnly?: boolean } = {}): Promise<{ items: RepoReleaseStatus[]; truncated: boolean }> {
    let repos = (await this.repos.list(owner, {})).filter((r) => !r.archived);
    if (filter.connectionId) repos = repos.filter((r) => r.connectionId === filter.connectionId);
    if (filter.ownerLogin) repos = repos.filter((r) => r.ownerLogin.toLowerCase() === filter.ownerLogin?.toLowerCase());
    const truncated = repos.length > OVERVIEW_MAX_REPOS;
    repos = repos.slice(0, OVERVIEW_MAX_REPOS);
    const out: RepoReleaseStatus[] = new Array(repos.length);
    let next = 0;
    const worker = async () => {
      while (next < repos.length) {
        const i = next++;
        const repo = repos[i]!;
        try {
          out[i] = await this.status(owner, repo.id);
        } catch (err) {
          out[i] = {
            repositoryId: repo.id,
            fullName: repo.fullName,
            ownerLogin: repo.ownerLogin,
            defaultBranch: repo.defaultBranch,
            private: repo.private,
            archived: repo.archived,
            latest: null,
            drafts: [],
            recent: [],
            commitsSince: 0,
            commitsTruncated: false,
            commits: [],
            suggestion: { version: null, bump: "none", counts: { major: 0, minor: 0, patch: 0 }, reason: null },
            error: err instanceof DomainError ? err.message : "the repository could not be read",
          };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(STATUS_CONCURRENCY, repos.length) }, worker));
    const items = filter.pendingOnly ? out.filter((s) => s.commitsSince > 0 || s.drafts.length > 0 || s.error) : out;
    return { items, truncated };
  }

  /** Release notes as GitHub would generate them from the merged pull requests since the previous release. */
  async notes(owner: UserId, repositoryId: TrackedRepoId, input: { tagName: string; targetCommitish?: string; previousTagName?: string }): Promise<{ name: string; body: string }> {
    const { repo, token } = await this.context(owner, repositoryId);
    if (!validTag(input.tagName)) throw invalid("tagName", "the tag name is not valid");
    const target = input.targetCommitish?.trim() || repo.defaultBranch;
    if (!validBranch(target)) throw invalid("targetCommitish", "the branch name is not valid");
    let previous = input.previousTagName?.trim() || undefined;
    if (previous !== undefined && !validTag(previous)) throw invalid("previousTagName", "the tag name is not valid");
    if (previous === undefined) {
      const list = await this.call(() => this.client.listReleases(token, repo.fullName, RELEASE_LIST));
      previous = list.find((r) => !r.draft && !r.prerelease)?.tagName;
    }
    const notes = await this.call(() => this.client.generateNotes(token, repo.fullName, { tagName: input.tagName, targetCommitish: target, previousTagName: previous }));
    return { name: notes.name, body: notes.body.slice(0, BODY_MAX) };
  }

  /**
   * Creates a release as draft or published. The tag must be free and the branch must exist. With an idempotency
   * key a repeated request returns the first answer instead of creating a second release.
   */
  async create(owner: UserId, repositoryId: TrackedRepoId, input: CreateReleaseInput, idempotencyKey?: string): Promise<ReleaseResult> {
    const tagName = (input.tagName ?? "").trim();
    if (!validTag(tagName)) throw invalid("tagName", "the tag name is not valid (letters, digits, . _ / + -, up to 100 characters)");
    const name = (input.name ?? "").trim() || tagName;
    if (name.length > 200) throw invalid("name", "the title is too long (200 characters at most)");
    const body = input.body ?? "";
    if (body.length > BODY_MAX) throw invalid("body", `the notes are too long (${BODY_MAX} characters at most)`);
    const { repo, token } = await this.context(owner, repositoryId);
    if (repo.archived) throw new DomainError("conflict", "the repository is archived, nothing can be released");
    const target = input.targetCommitish?.trim() || repo.defaultBranch;
    if (!validBranch(target)) throw invalid("targetCommitish", "the branch name is not valid");
    const draft = input.draft ?? true;
    const prerelease = input.prerelease ?? false;
    const scope = `create:${repo.id}:${tagName}`;

    return this.once(owner, idempotencyKey, scope, () =>
      this.locked(scope, async () => {
        if (!(await this.call(() => this.client.branchExists(token, repo.fullName, target)))) throw invalid("targetCommitish", `the branch "${target}" does not exist`);
        await this.requireFreeTag(token, repo.fullName, tagName);
        try {
          const created = await this.call(() =>
            this.client.createRelease(token, repo.fullName, { tagName, targetCommitish: target, name, body, draft, prerelease, makeLatest: (input.makeLatest ?? true) && !prerelease }),
          );
          return view(created);
        } catch (err) {
          if (err instanceof GitHubTagTaken) throw new DomainError("conflict", `the tag "${tagName}" already exists`);
          throw err;
        }
      }),
    );
  }

  /** Publishes a draft. The tag must still be free and the branch must exist. */
  async publish(owner: UserId, repositoryId: TrackedRepoId, releaseId: string, options: { makeLatest?: boolean } = {}, idempotencyKey?: string): Promise<ReleaseResult> {
    if (!/^\d{1,20}$/.test(releaseId)) throw invalid("releaseId", "not a release id");
    const { repo, token } = await this.context(owner, repositoryId);
    if (repo.archived) throw new DomainError("conflict", "the repository is archived, nothing can be released");
    const scope = `publish:${repo.id}:${releaseId}`;
    return this.once(owner, idempotencyKey, scope, () =>
      this.locked(scope, async () => {
        const list = await this.call(() => this.client.listReleases(token, repo.fullName, RELEASE_LIST));
        const draft = list.find((r) => r.id === releaseId);
        if (!draft) throw notFound("release");
        if (!draft.draft) throw new DomainError("conflict", "the release is already published");
        if (/^[A-Za-z0-9][A-Za-z0-9._/+-]*$/.test(draft.targetCommitish) && !/^[0-9a-f]{40}$/.test(draft.targetCommitish)) {
          if (!(await this.call(() => this.client.branchExists(token, repo.fullName, draft.targetCommitish)))) throw invalid("targetCommitish", `the branch "${draft.targetCommitish}" does not exist`);
        }
        if (await this.call(() => this.client.tagExists(token, repo.fullName, draft.tagName))) throw new DomainError("conflict", `the tag "${draft.tagName}" already exists`);
        const done = await this.call(() => this.client.publishRelease(token, repo.fullName, releaseId, (options.makeLatest ?? true) && !draft.prerelease));
        return view(done);
      }),
    );
  }

  private async requireFreeTag(token: string, fullName: string, tag: string): Promise<void> {
    if (await this.call(() => this.client.tagExists(token, fullName, tag))) throw new DomainError("conflict", `the tag "${tag}" already exists`);
    // A draft has no tag yet, so look for a release with the same tag too.
    const releases = await this.call(() => this.client.listReleases(token, fullName, RELEASE_LIST));
    if (releases.some((r) => r.tagName === tag)) throw new DomainError("conflict", `a release for the tag "${tag}" already exists`);
  }

  /** Runs `fn` once per idempotency key; a repeat returns the first answer. */
  private async once(owner: UserId, key: string | undefined, scope: string, fn: () => Promise<ReleaseView>): Promise<ReleaseResult> {
    if (key === undefined) return { release: await fn(), replayed: false };
    if (!validKey(key)) throw invalid("Idempotency-Key", "the key must be 8 to 128 characters: letters, digits and . _ : -");
    const now = this.clock.now();
    await this.actions.purge(new Date(now.getTime() - KEEP_KEYS_MS));
    for (let attempt = 0; attempt < 2; attempt++) {
      if (await this.actions.claim(owner, key, scope, now)) break;
      const existing = await this.actions.find(owner, key);
      if (!existing) continue;
      if (existing.scope !== scope) throw new DomainError("conflict", "this Idempotency-Key was used for a different request");
      if (existing.status === "done" && existing.response) return { release: revive(JSON.parse(existing.response) as ReleaseView), replayed: true };
      if (now.getTime() - existing.createdAt.getTime() < STALE_CLAIM_MS) throw new DomainError("conflict", "the same request is still being processed");
      await this.actions.release(owner, key); // an earlier attempt died without answering
      if (attempt === 1) throw new DomainError("conflict", "the same request is still being processed");
    }
    try {
      const release = await fn();
      await this.actions.complete(owner, key, JSON.stringify(release));
      return { release, replayed: false };
    } catch (err) {
      await this.actions.release(owner, key);
      throw err;
    }
  }

  /** One request at a time per scope (this instance), so a double click cannot pass the checks twice. */
  private async locked<T>(scope: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(scope) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(fn);
    this.locks.set(scope, run);
    try {
      return await run;
    } finally {
      if (this.locks.get(scope) === run) this.locks.delete(scope);
    }
  }

  private async context(owner: UserId, repositoryId: TrackedRepoId) {
    const repo = await this.repos.findById(owner, repositoryId);
    if (!repo) throw notFound("repository");
    const connection: GitHubConnection | null = await this.connections.findById(owner, repo.connectionId);
    if (!connection) throw notFound("GitHub connection");
    return { repo, token: this.access.token(connection) };
  }

  /** Translates what GitHub answers into errors that are safe to show. */
  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof DomainError || err instanceof GitHubTagTaken) throw err;
      if (err instanceof GitHubWriteRefused) throw new DomainError("forbidden", "GitHub refused: the connection has no write access to this repository (it needs the repo scope and a write role)");
      if (err instanceof GitHubRepoGone) throw notFound("repository on GitHub");
      if (err instanceof GitHubTokenRejected) throw new DomainError("conflict", "GitHub rejected the token, connect the account again");
      throw upstream("GitHub could not be reached");
    }
  }
}

function revive(r: ReleaseView): ReleaseView {
  return { ...r, createdAt: new Date(r.createdAt), publishedAt: r.publishedAt ? new Date(r.publishedAt) : null };
}
