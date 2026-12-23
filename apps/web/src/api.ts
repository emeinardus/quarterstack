// SPDX-License-Identifier: AGPL-3.0-only
import { lang, locale, t } from "./i18n";
import { dataOwner, forget, keepable, recall, remember, signedInAs } from "./offline";
import { dropSubscription } from "./push";

export interface RuntimeConfig {
  apiUrl: string;
  version: string;
  setupMode: boolean;
  configureVia?: "wizard" | "environment";
  missing?: string[];
  features: Record<string, boolean>;
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly title: string, readonly detail?: string) {
    super(detail ?? title);
  }
}

/**
 * The web bundle carries no build-time environment. /config.json on its own origin says where the API is
 * (written by the web container from QS_API_URL, or served by the all-in-one server); the API's /v1/meta
 * then describes the instance.
 */
export async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  let file: { apiUrl?: string };
  try {
    const res = await fetch("/config.json", { cache: "no-store" });
    if (!res.ok) throw new Error(`config.json: ${res.status}`);
    file = (await res.json()) as { apiUrl?: string };
    await remember("/config.json", file);
  } catch (e) {
    const kept = await recall<{ apiUrl?: string }>("/config.json");
    if (!kept) throw e;
    file = kept;
  }
  const { apiUrl } = file;
  const base = (apiUrl || "/api").replace(/\/+$/, "");
  const meta = await api<Omit<RuntimeConfig, "apiUrl">>(base, "/v1/meta");
  return { apiUrl: base, ...meta };
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The browser got no answer it may read; its own message ("Failed to fetch") helps nobody. */
export class NoAnswer extends TypeError {
  constructor() {
    super(t("The server did not answer. Please check your connection and try again.", "Der Server hat nicht geantwortet. Bitte prüfe deine Verbindung und versuche es noch einmal."));
  }
}

let csrfToken: string | null = null;
/** Set after sign-in or from /auth/status; sent with every changing request (double-submit CSRF protection). */
export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

let confirmer: (() => Promise<boolean>) | null = null;
/** How the person is asked for the password again; resolves to true when the server accepted it. */
export function setConfirmer(ask: (() => Promise<boolean>) | null) {
  confirmer = ask;
}

/** Keeps in step with who is signed in, whatever the answer was asked for. */
async function noteIdentity(path: string, body: unknown) {
  if (!/^\/v1\/auth\/(status|login|register)$/.test(path)) return;
  const user = (body as { user?: { id?: string } | null } | null)?.user;
  // Push messages of the person before would go on appearing on this device.
  if (await signedInAs(user?.id ?? null)) await dropSubscription();
}

export async function api<T>(base: string, path: string, init: RequestInit & { json?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const reading = !rest.method || rest.method === "GET";
  const url = `${base}${path}`;
  const asked = dataOwner();
  let res: Response;
  const send = () => fetch(url, {
    credentials: "include",
    ...rest,
    headers: {
      ...(json !== undefined && { "content-type": "application/json" }),
      ...(csrfToken && rest.method && rest.method !== "GET" && { "x-csrf-token": csrfToken }),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  try {
    try {
      res = await send();
      // A backend that sleeps between requests may need a second attempt. Reading twice does no harm.
      if (res.status === 503 && reading) res = await wait(1500).then(send);
    } catch (e) {
      if (!reading || navigator.onLine === false) throw e;
      res = await wait(1500).then(send);
    }
  } catch (e) {
    // No network: what was read last is better than nothing.
    const kept = reading && keepable(path) ? await recall<T>(url) : undefined;
    if (kept !== undefined) {
      await noteIdentity(path, kept);
      return kept;
    }
    throw e instanceof TypeError ? new NoAnswer() : e;
  }
  const body = res.status !== 204 && res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (res.status === 401) await forget();
  if (res.status === 403 && body?.title === "Confirmation required" && confirmer && (await confirmer())) return api<T>(base, path, init);
  if (!res.ok) throw new ApiError(res.status, body?.title ?? res.statusText, body?.detail);
  await noteIdentity(path, body);
  // The CSRF token is never written to the device.
  if (reading && keepable(path)) await remember(url, path.startsWith("/v1/auth/status") ? { ...body, csrfToken: null } : body, asked);
  return body as T;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: "admin" | "member";
  timezone: string;
  /** False until the person said where they are. */
  timezoneConfirmed: boolean;
}

export interface AuthStatus {
  signedIn: boolean;
  signupOpen: boolean;
  /** Nobody has an account yet: the first one needs the setup code. */
  firstAccount: boolean;
  user: User | null;
  csrfToken: string | null;
  methods: { id: string; label: string }[];
  /** The language saved with the account, if one was chosen. */
  language?: "en" | "de" | null;
  /** How a forgotten password is recovered; null when password sign-in is off. */
  passwordReset?: "email" | "operator" | null;
}

export interface Profile extends User {
  language: "en" | "de" | null;
  hasPassword: boolean;
}

export interface SessionInfo {
  id: string;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

export interface Area {
  id: string;
  name: string;
  slug: string;
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  status: "active" | "planned" | "paused" | "archived";
  areaId: string | null;
  startDate: string | null;
  targetDate: string | null;
}

export interface StandupEntry {
  kind: "commit" | "done" | "in_progress" | "pull_request" | "review" | "note";
  id: string;
  text: string;
  ref?: string;
  state?: "open" | "merged" | "closed";
  url?: string | null;
}
export interface StandupDay {
  date: string;
  entries: StandupEntry[];
  complete: boolean;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: "open" | "in_progress" | "done";
  priority: "low" | "medium" | "high";
  dueDate: string | null;
}

export interface Note {
  id: string;
  projectId: string | null;
  title: string;
  body: string;
  tags: string[];
  dailyDate: string | null;
  updatedAt: string;
}

export interface NoteLinks {
  outgoing: { title: string; noteId: string | null }[];
  backlinks: { id: string; title: string }[];
}

export interface InboxItem {
  id: string;
  kind: "thought" | "link" | "snippet";
  text: string;
  url: string | null;
  createdAt: string;
  handledAt: string | null;
  handledAs: "note" | "task" | "bookmark" | "archived" | null;
  targetId: string | null;
}

export interface Snippet {
  id: string;
  title: string;
  command: string;
  projectId: string | null;
}

export interface Bookmark {
  id: string;
  url: string;
  title: string;
  description: string | null;
  fetchedAt: string | null;
  fetchError: string | null;
  createdAt: string;
}

export interface SearchHit {
  kind: "project" | "task" | "note" | "bookmark" | "inbox" | "skill";
  id: string;
  title: string;
  snippet: string;
}

export interface Dashboard {
  today: string;
  counts: { open: number; dueToday: number; overdue: number; reviews: number; openPulls: number };
  reviews: { repo: string; number: number; title: string; author: string | null; url: string; projectName: string | null; updatedAt: string }[];
  tasks: { id: string; title: string; priority: Task["priority"]; dueDate: string | null; projectId: string; status: Task["status"]; projectName: string | null }[];
  activity: { source: "github" | "task" | "note"; kind: "pull request" | "issue" | "task" | "note"; action: "created" | "updated" | "done" | "closed" | "merged"; title: string; ref: string | null; url: string | null; projectId: string | null; projectName: string | null; at: string }[];
  cloudAccounts: number;
  quotas: { account: string; metric: string; percent: number }[];
  sync: { lastAt: string | null; failed: number; repositories: number } | null;
}

export const errorText = (e: unknown) => (e instanceof ApiError ? (e.detail ?? e.title) : e instanceof NoAnswer ? e.message : String(e));

/** Today's date in the browser's time zone as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** 2026-12-26 -> 26.12.2026 */
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return lang === "de" ? `${d}.${m}.${y}` : `${d} ${EN_MONTHS[Number(m) - 1]} ${y}`;
}

/** "21.12.2026, 10:30" in the browser's time zone (or the given one). */
export function formatTimestamp(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: lang === "de" ? "2-digit" : "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone }).format(d);
}

/** Links from GitHub are only followed when they are plain web addresses. */
export function safeHref(url: string): string | undefined {
  return /^https?:\/\//i.test(url) ? url : undefined;
}

export interface GitHubConnection {
  id: string;
  login: string;
  scopes: string;
  expired: boolean;
  createdAt: string;
}

export interface GitHubStatus {
  setup: { registerUrl: string; homepageUrl: string; callbackUrl: string };
  installUrl?: string | null;
  configured: boolean;
  mode: "app" | "oauth";
  scopes: string;
  webhook: { enabled: boolean; url: string };
  connections: GitHubConnection[];
}

export interface RemoteRepo {
  id: string;
  fullName: string;
  owner: string;
  ownerType: "User" | "Organization";
  name: string;
  private: boolean;
  archived: boolean;
  defaultBranch: string;
  description: string | null;
  /** False when this account may only read; absent when GitHub did not say. */
  canWrite?: boolean;
  trackedId: string | null;
}

export interface TrackedRepo {
  id: string;
  connectionId: string;
  fullName: string;
  private: boolean;
  archived: boolean;
  defaultBranch: string;
  projectId: string | null;
  syncedAt: string | null;
  syncError: string | null;
  webhookAt: string | null;
}

export interface PullRequest {
  id: string;
  repositoryId: string;
  repoFullName: string;
  projectId: string | null;
  number: number;
  title: string;
  author: string | null;
  state: "open" | "closed" | "merged";
  draft: boolean;
  headRef: string;
  baseRef: string;
  url: string;
  labels: string[];
  updatedAt: string;
}

export interface Issue {
  id: string;
  repositoryId: string;
  repoFullName: string;
  projectId: string | null;
  number: number;
  title: string;
  author: string | null;
  state: "open" | "closed";
  url: string;
  labels: string[];
  assignees: string[];
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  category: string;
  title: string;
  body: string;
  link: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationPreferences {
  mailDriver: "log" | "smtp" | "postmark" | "resend";
  mailSends: boolean;
  language: "de" | "en";
  push: { enabled: false } | { enabled: true; publicKey: string };
  categories: { category: string; app: boolean; email: boolean; push: boolean }[];
}

export interface EmailDelivery {
  id: string;
  title: string;
  status: "sent" | "failed" | "skipped";
  error: string | null;
  createdAt: string;
}

/** Names of the notification categories for the screen. Unknown (newer) categories show their key. */
export const CATEGORY_LABELS: Record<string, { title: string; text: string }> = {
  pull_request_opened: { title: t("New pull request", "Neuer Pull Request"), text: t("Someone else opens a pull request in one of your repositories.", "Jemand anderes eröffnet einen Pull Request in einem deiner Repositories.") },
  assigned: { title: t("Assigned to you", "Dir zugewiesen"), text: t("An issue or pull request is assigned to your GitHub account.", "Ein Issue oder Pull Request wird deinem GitHub-Konto zugewiesen.") },
  daily_digest: { title: t("Daily digest", "Tagesüberblick"), text: t("Tasks, assignments and open pull requests, once a day at your time.", "Aufgaben, Zuweisungen und offene Pull Requests, einmal am Tag zu deiner Uhrzeit.") },
  usage_warning: { title: t("Cloud usage", "Cloud-Verbrauch"), text: t("A quota of your cloud accounts reaches 80 % or 95 % of its limit.", "Ein Kontingent deiner Cloud-Konten erreicht 80 % oder 95 % seines Limits.") },
  review_done: { title: t("Review ready", "Review fertig"), text: t("A Claude review of your pull request is done and waiting for you.", "Eine Claude-Review deines Pull Requests ist fertig und wartet auf dich.") },
  repository_problem: { title: t("Problem with a repository", "Problem mit einem Repository"), text: t("A tracked repository was deleted on GitHub.", "Ein verfolgtes Repository wurde bei GitHub gelöscht.") },
};

export interface DigestSettings {
  enabled: boolean;
  time: string;
  timezone: string;
  weekdays: number[];
  scheduler: "internal" | "external" | "off";
  catchUpMinutes: number;
  mailSends: boolean;
}

export const WEEKDAY_LABELS = lang === "de" ? ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export interface SkillIssue {
  level: "error" | "warning";
  code: string;
  message: string;
  path?: string;
}

export interface SkillSummary {
  id: string;
  name: string;
  description: string;
  version: number;
  fileCount: number;
  totalSize: number;
  projectIds: string[];
  updatedAt: string;
}

export interface SkillDetail {
  skill: SkillSummary;
  files: { path: string; size: number; text: boolean }[];
  issues: SkillIssue[];
}

export interface SkillFileContent {
  path: string;
  size: number;
  text: string | null;
  base64: string | null;
}

export interface SkillSaveResult {
  skill: SkillSummary;
  changed: boolean;
  created: boolean;
  issues: SkillIssue[];
}

export interface SkillVersionRow {
  number: number;
  name: string;
  description: string;
  label: string | null;
  createdAt: string;
  fileCount: number;
  totalSize: number;
}

export interface SkillFileChange {
  path: string;
  status: "added" | "removed" | "changed" | "same";
  sizeBefore: number | null;
  sizeAfter: number | null;
}

export interface SkillDiffLine {
  t: "same" | "add" | "del";
  line: string;
}

export interface AccessToken {
  id: string;
  name: string;
  scope: "skills" | "full";
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1_048_576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1_048_576).toFixed(1)} MB`);

export interface CloudProviderField {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  multiline?: boolean;
  help?: string;
}

export interface CloudProvider {
  id: string;
  displayName: string;
  fields: CloudProviderField[];
}

export interface CloudMetric {
  key: string;
  label: string;
  unit: string;
  value: number;
  limit?: number;
  effectiveLimit: number | null;
  percent: number | null;
  breakdown?: { name: string; value: number }[];
}

export interface CloudAccount {
  id: string;
  provider: string;
  providerName: string;
  name: string;
  areaId: string | null;
  accountLabel: string | null;
  plan: string | null;
  enabled: boolean;
  periodStartDay: number;
  limits: Record<string, number>;
  credentials: Record<string, { secret: boolean; set: boolean; value: string | null }>;
  attemptedAt: string | null;
  fetchedAt: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  approximate: boolean;
  error: string | null;
  metrics: CloudMetric[];
}

export interface ReleaseView {
  id: string;
  tagName: string;
  name: string | null;
  body: string;
  draft: boolean;
  prerelease: boolean;
  targetCommitish: string;
  url: string;
  createdAt: string;
  publishedAt: string | null;
}

export interface RepoReleaseStatus {
  repositoryId: string;
  fullName: string;
  ownerLogin: string;
  defaultBranch: string;
  private: boolean;
  archived: boolean;
  latest: ReleaseView | null;
  drafts: ReleaseView[];
  recent: ReleaseView[];
  commitsSince: number;
  commitsTruncated: boolean;
  commits: { sha: string; subject: string }[];
  suggestion: { version: string | null; bump: "major" | "minor" | "patch" | "initial" | "none"; counts: { major: number; minor: number; patch: number }; reason: "no_commits" | "tag_not_a_version" | null };
  error: string | null;
}

// ---- Claude reviews ----

export interface ReviewFinding {
  path: string | null;
  line: number | null;
  severity: "blocker" | "hint" | "nit";
  title: string | null;
  text: string;
}

export type ReviewRunStatus = "queued" | "running" | "done" | "failed" | "posting" | "posted";

export interface ReviewRunView {
  id: string;
  repositoryId: string;
  repoFullName: string;
  pullNumber: number;
  pullTitle: string;
  ruleId: string | null;
  skillName: string | null;
  skillVersion: number | null;
  headSha: string;
  baseRef: string;
  status: ReviewRunStatus;
  step: string | null;
  error: string | null;
  report: { summary: string; findings: ReviewFinding[] } | null;
  autoPost: boolean;
  requestChanges: boolean;
  postedEvent: "COMMENT" | "REQUEST_CHANGES" | null;
  postedUrl: string | null;
  postedComments: number | null;
  postedAt: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ReviewCandidate {
  repositoryId: string;
  repoFullName: string;
  number: number;
  title: string;
  author: string | null;
  draft: boolean;
  headRef: string;
  baseRef: string;
  headSha: string;
  url: string;
  updatedAt: string;
  rule: { id: string; name: string; autoPost: boolean } | null;
  lastRun: ReviewRunView | null;
  outdated: boolean;
}

export interface ReviewRule {
  id: string;
  name: string;
  repoPattern: string;
  basePattern: string;
  skillId: string | null;
  active: boolean;
  autoPost: boolean;
  requestChanges: boolean;
}

export interface RunnerOverview {
  /** Only admins may start reviews. */
  mayStart: boolean;
  kind: "off" | "docker" | "local";
  ready: boolean;
  detail: string;
  version: string | null;
  pausedUntil: string | null;
  queued: number;
  running: number;
}

export interface SkillStorageView {
  connected: boolean;
  storage: { provider: "github"; fullName: string; branch: string; private: boolean; url: string; checkedAt: string | null; error: string | null; problems: { path: string; message: string }[] } | null;
  unsaved: number;
}
