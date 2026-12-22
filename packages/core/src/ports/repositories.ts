// SPDX-License-Identifier: AGPL-3.0-only
import type { Snippet } from "../domain/snippet";
import type { SnippetId } from "../domain/ids";
import type { ApiToken } from "../domain/api-token";
import type { CloudAccount, CloudSnapshot } from "../domain/cloud";
import type { ReviewRuleId, ReviewRunId } from "../domain/ids";
import type { ReviewRule, ReviewRun, ReviewRunStatus } from "../domain/review";
import type { ApiTokenId, CloudAccountId, SkillId, BookmarkId, GitHubConnectionId, InboxItemId, NoteId, NotificationId, ProjectId, TaskId, TrackedRepoId, UserId } from "../domain/ids";
import type { Note } from "../domain/note";
import type { Bookmark } from "../domain/bookmark";
import type { Skill, SkillSummary, SkillVersion, SkillStorage } from "../domain/skill";
import type { InboxItem, InboxOutcome } from "../domain/inbox";
import type { Area, AreaId } from "../domain/area";
import type { Project, ProjectStatus, Task, TaskPriority, TaskStatus } from "../domain/project";
import type { LinkedIdentity } from "../domain/identity";
import type { GitHubConnection, Issue, IssueState, PullRequest, PullRequestState, TrackedRepo } from "../domain/github";
import type { Session, SessionId } from "../domain/session";
import type { User } from "../domain/user";
import type { DigestSettings } from "../domain/digest";
import type { EmailDelivery, Notification, NotificationCategory, NotificationChannel } from "../domain/notification";

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface PageRequest {
  limit: number;
  cursor?: string | null;
}

export interface UserRepository {
  findById(id: UserId): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  count(): Promise<number>;
  countAdmins(): Promise<number>;
  save(user: User): Promise<void>;
  /** Saves the account only if there is none yet, also when two requests arrive at once. False: there is one. */
  saveFirst(user: User): Promise<boolean>;
  /** Removes the account and everything that belongs to it. */
  delete(id: UserId): Promise<void>;
}

export interface SessionRepository {
  create(session: Session): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<Session | null>;
  listForUser(userId: UserId): Promise<Session[]>;
  delete(userId: UserId, id: SessionId): Promise<void>;
  /** Notes that the person just proved who they are. */
  confirm(userId: UserId, id: SessionId, at: Date): Promise<void>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
  /** Ends all sessions of a person, optionally except one. */
  deleteForUser(userId: UserId, exceptId?: SessionId): Promise<void>;
  deleteExpired(now: Date): Promise<number>;
}

/** One-time links for a forgotten password. Only the hash of the token is stored. */
export interface PasswordResetRepository {
  create(reset: { tokenHash: string; userId: UserId; expiresAt: Date }): Promise<void>;
  /** Returns the entry and removes it in one step, so a link works once. */
  take(tokenHash: string): Promise<{ userId: UserId; expiresAt: Date } | null>;
  deleteForUser(userId: UserId): Promise<void>;
}

export interface IdentityRepository {
  find(provider: string, subject: string): Promise<LinkedIdentity | null>;
  listForUser(userId: UserId): Promise<LinkedIdentity[]>;
  save(identity: LinkedIdentity): Promise<void>;
  deleteForUser(userId: UserId): Promise<void>;
}

export interface AreaRepository {
  findById(owner: UserId, id: AreaId): Promise<Area | null>;
  findBySlug(owner: UserId, slug: string): Promise<Area | null>;
  list(owner: UserId): Promise<Area[]>;
  save(area: Area): Promise<void>;
}

export interface ProjectFilter {
  status?: ProjectStatus[];
  areaId?: AreaId;
}

export interface ProjectRepository {
  findById(owner: UserId, id: ProjectId): Promise<Project | null>;
  list(owner: UserId, filter: ProjectFilter, page: PageRequest): Promise<Page<Project>>;
  save(project: Project): Promise<void>;
  delete(owner: UserId, id: ProjectId): Promise<void>;
}

export interface TaskFilter {
  projectId?: ProjectId;
  status?: TaskStatus[];
  priority?: TaskPriority[];
  /** Tasks with a due date on or before this ISO date. Tasks without a due date never match. */
  dueBefore?: string;
}

export interface TaskRepository {
  findById(owner: UserId, id: TaskId): Promise<Task | null>;
  list(owner: UserId, filter: TaskFilter, page: PageRequest): Promise<Page<Task>>;
  save(task: Task): Promise<void>;
  delete(owner: UserId, id: TaskId): Promise<void>;
  /** The task made from a GitHub issue, identified by "owner/name#number". */
  findByGitHubIssue(owner: UserId, ref: string): Promise<Task | null>;
}

export interface TaskCounts {
  open: number;
  dueToday: number;
  overdue: number;
}

/** Targeted reads for the overview page. Everything comes from the local database. */
export interface DashboardRepository {
  taskCounts(owner: UserId, today: string, projectId?: ProjectId): Promise<TaskCounts>;
  /** Open tasks due today or earlier, most overdue first. */
  dueTasks(owner: UserId, today: string, limit: number, projectId?: ProjectId): Promise<Task[]>;
  recentTasks(owner: UserId, limit: number, projectId?: ProjectId): Promise<Task[]>;
  recentNotes(owner: UserId, limit: number, projectId?: ProjectId): Promise<{ id: string; title: string; projectId: ProjectId | null; createdAt: Date; updatedAt: Date }[]>;
}

export interface NoteFilter {
  projectId?: ProjectId;
  /** Lower-case tag without the #. */
  tag?: string;
  /** "only": daily notes. "exclude": everything else. Not set: both. */
  daily?: "only" | "exclude";
}

export interface NoteRepository {
  findById(owner: UserId, id: NoteId): Promise<Note | null>;
  list(owner: UserId, filter: NoteFilter, page: PageRequest): Promise<Page<Note>>;
  /** Saves the note itself; links and tags are saved with `setDerived`. */
  save(note: Note): Promise<void>;
  delete(owner: UserId, id: NoteId): Promise<void>;
  /** The oldest note with this title (compared by title key), if any. */
  findByTitleKey(owner: UserId, key: string): Promise<Note | null>;
  countByTitleKey(owner: UserId, key: string): Promise<number>;
  findDaily(owner: UserId, date: string): Promise<Note | null>;
  /** Replaces what is known about the note's links and tags. */
  setDerived(owner: UserId, id: NoteId, derived: { links: { title: string; key: string }[]; tags: string[] }): Promise<void>;
  /** The links written in a note, as written. */
  linksFrom(owner: UserId, id: NoteId): Promise<{ title: string; key: string }[]>;
  /** Notes that link to a title key, newest first. */
  linksTo(owner: UserId, key: string, limit: number): Promise<Note[]>;
  tags(owner: UserId): Promise<{ tag: string; count: number }[]>;
}

export interface InboxFilter {
  /** True: only entries still to sort. False: only handled ones. */
  open: boolean;
}

export interface InboxRepository {
  insert(item: InboxItem): Promise<void>;
  findById(owner: UserId, id: InboxItemId): Promise<InboxItem | null>;
  list(owner: UserId, filter: InboxFilter, limit: number): Promise<InboxItem[]>;
  countOpen(owner: UserId): Promise<number>;
  markHandled(owner: UserId, id: InboxItemId, outcome: InboxOutcome, targetId: string | null, at: Date): Promise<void>;
  delete(owner: UserId, id: InboxItemId): Promise<void>;
}

export interface BookmarkRepository {
  findById(owner: UserId, id: BookmarkId): Promise<Bookmark | null>;
  findByUrl(owner: UserId, url: string): Promise<Bookmark | null>;
  list(owner: UserId, page: PageRequest): Promise<Page<Bookmark>>;
  save(bookmark: Bookmark): Promise<void>;
  delete(owner: UserId, id: BookmarkId): Promise<void>;
}

export interface GitHubConnectionRepository {
  list(owner: UserId): Promise<GitHubConnection[]>;
  findById(owner: UserId, id: GitHubConnectionId): Promise<GitHubConnection | null>;
  findByGitHubUser(owner: UserId, githubUserId: string): Promise<GitHubConnection | null>;
  save(connection: GitHubConnection): Promise<void>;
  /** Also removes the tracked repositories of the connection. */
  delete(owner: UserId, id: GitHubConnectionId): Promise<void>;
}

export interface TrackedRepoFilter {
  projectId?: ProjectId;
  connectionId?: GitHubConnectionId;
}

export type TrackedRepoPatch = Partial<Omit<TrackedRepo, "id" | "ownerId" | "connectionId" | "githubId" | "createdAt">>;

export interface TrackedRepoRepository {
  list(owner: UserId, filter?: TrackedRepoFilter): Promise<TrackedRepo[]>;
  findById(owner: UserId, id: TrackedRepoId): Promise<TrackedRepo | null>;
  findByGitHubId(owner: UserId, githubId: string): Promise<TrackedRepo | null>;
  /** Everyone who tracks this repository (webhooks are not tied to a person). */
  listByGitHubId(githubId: string): Promise<TrackedRepo[]>;
  save(repo: TrackedRepo): Promise<void>;
  /** Changes only these fields of a repository that is still tracked: what else happened to it meanwhile stays. False when it is gone. */
  patch(id: TrackedRepoId, changes: TrackedRepoPatch): Promise<boolean>;
  delete(owner: UserId, id: TrackedRepoId): Promise<void>;
}

export interface CodeFilter<S extends string> {
  repositoryId?: TrackedRepoId;
  projectId?: ProjectId;
  state?: S[];
}

/**
 * Pull requests and issues copied from GitHub. Rows belong to a tracked repository and leave with it.
 * An upsert never replaces a row with older data (compared by `updatedAt`), so a late webhook cannot undo a newer one.
 */
export interface GitHubDataRepository {
  upsertPullRequests(repositoryId: TrackedRepoId, items: Omit<PullRequest, "id" | "repositoryId" | "repoFullName" | "projectId">[]): Promise<void>;
  upsertIssues(repositoryId: TrackedRepoId, items: Omit<Issue, "id" | "repositoryId" | "repoFullName" | "projectId">[]): Promise<void>;
  /** Most recently changed first. */
  listPullRequests(owner: UserId, filter: CodeFilter<PullRequestState>, limit: number): Promise<PullRequest[]>;
  listIssues(owner: UserId, filter: CodeFilter<IssueState>, limit: number): Promise<Issue[]>;
  /** What is stored about one pull request / issue by its number, or null if it has not been seen. */
  findPullRequestByNumber(repositoryId: TrackedRepoId, number: number): Promise<{ assignees: string[] } | null>;
  findIssueByNumber(repositoryId: TrackedRepoId, number: number): Promise<{ assignees: string[] } | null>;
  findIssue(owner: UserId, id: string): Promise<Issue | null>;
}

export interface NotificationListOptions {
  unreadOnly: boolean;
  limit: number;
}

export interface NotificationRepository {
  /** False when the person already has a notification with this dedup key. */
  insert(notification: Notification): Promise<boolean>;
  /** Only notifications that are shown in the inbox, newest first. */
  list(owner: UserId, options: NotificationListOptions): Promise<Notification[]>;
  unreadCount(owner: UserId): Promise<number>;
  /** `ids` undefined: all of the person's notifications. */
  markRead(owner: UserId, ids: NotificationId[] | undefined, at: Date): Promise<void>;
  recordDelivery(delivery: EmailDelivery): Promise<void>;
  listDeliveries(owner: UserId, limit: number): Promise<(EmailDelivery & { title: string })[]>;
}

export interface DigestRepository {
  find(owner: UserId): Promise<DigestSettings | null>;
  save(settings: DigestSettings): Promise<void>;
  listEnabled(): Promise<DigestSettings[]>;
  /** True for the first caller of a person and local date: that one builds the digest. */
  claim(owner: UserId, localDate: string, at: Date): Promise<boolean>;
  release(owner: UserId, localDate: string): Promise<void>;
  /** Forgets claims for dates before `localDate` (they only matter for the day they were made). */
  prune(localDate: string): Promise<void>;
}

export interface StoredPreference {
  category: NotificationCategory;
  channel: NotificationChannel;
  enabled: boolean;
}

export interface PreferenceRepository {
  list(owner: UserId): Promise<StoredPreference[]>;
  set(owner: UserId, category: NotificationCategory, channel: NotificationChannel, enabled: boolean): Promise<void>;
}

/** Skills and their versions. File contents are stored once per hash and shared by versions. */
export interface SkillRepository {
  findById(owner: UserId, id: SkillId): Promise<Skill | null>;
  findByName(owner: UserId, name: string): Promise<Skill | null>;
  findSummary(owner: UserId, id: SkillId): Promise<SkillSummary | null>;
  list(owner: UserId, filter?: { projectId?: ProjectId }): Promise<SkillSummary[]>;
  /**
   * In one step: stores the contents, adds the version, creates or updates the skill row, assigns the
   * version number, and drops versions older than the newest `keep`, together with contents no version uses.
   */
  saveVersion(skill: Skill, version: SkillVersion, contents: Map<string, Uint8Array>, keep: number): Promise<void>;
  getVersion(owner: UserId, id: SkillId, number: number): Promise<SkillVersion | null>;
  listVersions(owner: UserId, id: SkillId): Promise<SkillVersion[]>;
  readContent(owner: UserId, sha256: string): Promise<Uint8Array | null>;
  delete(owner: UserId, id: SkillId): Promise<void>;
  projectIds(owner: UserId, id: SkillId): Promise<ProjectId[]>;
  setProjects(owner: UserId, id: SkillId, projectIds: ProjectId[]): Promise<void>;
  /** The folder of a skill in the repository. */
  setPath(owner: UserId, id: SkillId, path: string): Promise<void>;
  /** Forgets every folder, because another repository was chosen. */
  clearPaths(owner: UserId): Promise<void>;
}

export interface SkillStorageRepository {
  find(owner: UserId): Promise<SkillStorage | null>;
  /** Adds or replaces the one storage of this person. */
  save(storage: SkillStorage): Promise<void>;
  patch(owner: UserId, changes: Partial<Pick<SkillStorage, "fullName" | "private" | "url" | "commit" | "checkedAt" | "error" | "problems">>): Promise<void>;
}

export interface ApiTokenRepository {
  insert(token: ApiToken): Promise<void>;
  findByHash(tokenHash: string): Promise<ApiToken | null>;
  listForUser(owner: UserId): Promise<ApiToken[]>;
  touch(id: ApiTokenId, at: Date): Promise<void>;
  delete(owner: UserId, id: ApiTokenId): Promise<void>;
  deleteForUser(owner: UserId): Promise<void>;
}

export interface CloudAccountRepository {
  list(owner: UserId): Promise<CloudAccount[]>;
  /** Every enabled account of every person; for the scheduler. */
  listEnabled(): Promise<CloudAccount[]>;
  find(owner: UserId, id: CloudAccountId): Promise<CloudAccount | null>;
  insert(account: CloudAccount): Promise<void>;
  update(account: CloudAccount): Promise<void>;
  delete(owner: UserId, id: CloudAccountId): Promise<void>;
  snapshots(accountIds: CloudAccountId[]): Promise<CloudSnapshot[]>;
  /** Replaces the latest snapshot of the account. */
  saveSnapshot(snapshot: CloudSnapshot): Promise<void>;
  /** The highest warning level (80 or 95) already sent for a metric in a period; 0 if none. */
  warningLevel(accountId: CloudAccountId, metricKey: string, periodKey: string): Promise<number>;
  setWarning(accountId: CloudAccountId, metricKey: string, periodKey: string, level: number, at: Date): Promise<void>;
}

/** A request that changes something on GitHub and may be repeated by mistake (double click, retry). */
export interface ReleaseAction {
  key: string;
  /** What the key was first used for, e.g. "create:<repo>:<tag>". The same key for another request is refused. */
  scope: string;
  status: "pending" | "done";
  /** The answer that was given, as JSON; null while pending. */
  response: string | null;
  createdAt: Date;
}

export interface ReleaseActionRepository {
  find(owner: UserId, key: string): Promise<ReleaseAction | null>;
  /** Takes the key for this request. False when the key is already taken. */
  claim(owner: UserId, key: string, scope: string, now: Date): Promise<boolean>;
  complete(owner: UserId, key: string, response: string): Promise<void>;
  /** Frees the key again (the request failed, so repeating it is fine). */
  release(owner: UserId, key: string): Promise<void>;
  /** Forgets keys older than `before`. */
  purge(before: Date): Promise<void>;
}

// ---- reviews ----

export interface ReviewRuleRepository {
  list(owner: UserId): Promise<ReviewRule[]>;
  find(owner: UserId, id: ReviewRuleId): Promise<ReviewRule | null>;
  save(rule: ReviewRule): Promise<void>;
  remove(owner: UserId, id: ReviewRuleId): Promise<void>;
}

export interface ReviewRunFilter {
  repositoryId?: TrackedRepoId;
  pullNumber?: number;
  status?: ReviewRunStatus[];
  limit?: number;
}

export interface ReviewRunRepository {
  insert(run: ReviewRun): Promise<void>;
  find(owner: UserId, id: ReviewRunId): Promise<ReviewRun | null>;
  list(owner: UserId, filter: ReviewRunFilter): Promise<ReviewRun[]>;
  /** The newest run of this pull request at this commit that has not failed. */
  findForCommit(owner: UserId, repositoryId: TrackedRepoId, pullNumber: number, headSha: string): Promise<ReviewRun | null>;
  /** Changes a run only while it is in one of the `from` states. False when it was in another state. */
  update(owner: UserId, id: ReviewRunId, from: ReviewRunStatus[], patch: ReviewRunPatch): Promise<boolean>;
  /** Runs that were queued when the server stopped (any owner), oldest first. */
  queued(): Promise<ReviewRun[]>;
  /** Marks runs that were running when the server stopped as failed. Returns how many. */
  failRunning(error: string, now: Date): Promise<number>;
}

export type ReviewRunPatch = Partial<Pick<ReviewRun, "status" | "step" | "error" | "report" | "commentable" | "postedEvent" | "postedUrl" | "postedComments" | "postedAt" | "startedAt" | "finishedAt" | "skillName" | "skillVersion">>;

export interface SnippetRepository {
  findById(owner: UserId, id: SnippetId): Promise<Snippet | null>;
  /** By title. */
  list(owner: UserId, limit: number): Promise<Snippet[]>;
  save(snippet: Snippet): Promise<void>;
  delete(owner: UserId, id: SnippetId): Promise<void>;
}

export interface FocusRepository {
  until(owner: UserId): Promise<Date | null>;
  set(owner: UserId, until: Date | null): Promise<void>;
  holdMail(owner: UserId, notificationId: NotificationId): Promise<void>;
  held(owner: UserId): Promise<Notification[]>;
  /** False when somebody else already took it, so a mail goes out once. */
  takeHeld(notificationId: NotificationId): Promise<boolean>;
  ownersWithHeldMail(): Promise<UserId[]>;
}
