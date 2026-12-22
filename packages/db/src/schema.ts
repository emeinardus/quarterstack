// SPDX-License-Identifier: AGPL-3.0-only
import type { ColumnType } from "kysely";

/** Timestamps: Date on PostgreSQL (timestamptz), ISO text on SQLite. Repositories normalise both. */
type Timestamp = ColumnType<Date | string, Date | string, Date | string>;

export interface UsersTable {
  id: string;
  email: string;
  name: string;
  role: string;
  password_hash: string;
  timezone: string;
  timezone_confirmed: number;
  language: string | null;
  email_verified_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface SnippetsTable {
  id: string;
  owner_id: string;
  title: string;
  command: string;
  project_id: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface StandupDaysTable {
  owner_id: string;
  local_date: string;
  /** JSON list of StandupEntry. */
  entries_json: string;
  complete: number;
  saved_at: Timestamp;
}

export interface FocusBlocksTable {
  user_id: string;
  until_at: Timestamp;
}

export interface HeldMailsTable {
  notification_id: string;
  user_id: string;
}

export interface PasswordResetsTable {
  token_hash: string;
  user_id: string;
  expires_at: Timestamp;
}

export interface SessionsTable {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent: string | null;
  expires_at: Timestamp;
  confirmed_at: Timestamp | null;
  created_at: Timestamp;
}

export interface AreasTable {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ProjectsTable {
  id: string;
  owner_id: string;
  area_id: string | null;
  name: string;
  description: string | null;
  status: string;
  start_date: string | null;
  target_date: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface TasksTable {
  id: string;
  owner_id: string;
  project_id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  github_issue_id: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface NotesTable {
  id: string;
  owner_id: string;
  project_id: string | null;
  title: string;
  body: string;
  title_key: string;
  daily_date: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface NoteLinksTable {
  owner_id: string;
  note_id: string;
  target_title: string;
  target_key: string;
}

export interface NoteTagsTable {
  owner_id: string;
  note_id: string;
  tag: string;
}

export interface InboxItemsTable {
  id: string;
  owner_id: string;
  kind: string;
  text: string;
  url: string | null;
  created_at: Timestamp;
  handled_at: Timestamp | null;
  handled_as: string | null;
  target_id: string | null;
}

export interface BookmarksTable {
  id: string;
  owner_id: string;
  url: string;
  title: string;
  description: string | null;
  fetched_at: Timestamp | null;
  fetch_error: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface SearchIndexTable {
  owner_id: string;
  kind: string;
  ref_id: string;
  project_id: string | null;
  title: string;
  title_norm: string;
  body: string;
  norm: string;
  updated_at: Timestamp;
}

export interface IdentitiesTable {
  id: string;
  user_id: string;
  provider: string;
  subject: string;
  email: string | null;
  created_at: Timestamp;
}

export interface GitHubConnectionsTable {
  id: string;
  user_id: string;
  github_user_id: string;
  login: string;
  scopes: string;
  token_ciphertext: string;
  token_nonce: string;
  key_version: number;
  expires_at: Timestamp | null;
  refresh_ciphertext: string | null;
  refresh_nonce: string | null;
  refresh_key_version: number | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface GitHubRepositoriesTable {
  id: string;
  owner_id: string;
  connection_id: string;
  github_id: string;
  full_name: string;
  owner_login: string;
  name: string;
  is_private: number;
  archived: number;
  default_branch: string;
  project_id: string | null;
  synced_at: Timestamp | null;
  sync_error: string | null;
  webhook_at: Timestamp | null;
  access_ok: number;
  access_checked_at: Timestamp | null;
  created_at: Timestamp;
}

export interface GitHubPullRequestsTable {
  id: string;
  repository_id: string;
  number: number;
  title: string;
  author: string | null;
  state: string;
  draft: number;
  head_ref: string;
  base_ref: string;
  head_sha: string;
  url: string;
  assignees: string;
  requested_reviewers: string;
  labels: string;
  created_at: Timestamp;
  updated_at: Timestamp;
  closed_at: Timestamp | null;
  merged_at: Timestamp | null;
}

export interface GitHubIssuesTable {
  id: string;
  repository_id: string;
  number: number;
  title: string;
  author: string | null;
  state: string;
  url: string;
  assignees: string;
  labels: string;
  created_at: Timestamp;
  updated_at: Timestamp;
  closed_at: Timestamp | null;
}

export interface ConfigAuditTable {
  id: string;
  user_id: string | null;
  key: string;
  action: string;
  created_at: Timestamp;
}

export interface PushSubscriptionsTable {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: Timestamp;
  last_success_at: Timestamp | null;
  failures: number;
}

export interface NotificationsTable {
  id: string;
  user_id: string;
  category: string;
  title: string;
  body: string;
  link: string | null;
  dedup_key: string;
  in_app: number;
  created_at: Timestamp;
  read_at: Timestamp | null;
}

export interface NotificationPreferencesTable {
  user_id: string;
  category: string;
  channel: string;
  enabled: number;
}

export interface EmailDeliveriesTable {
  id: string;
  notification_id: string;
  user_id: string;
  status: string;
  error: string | null;
  created_at: Timestamp;
}

export interface DigestSettingsTable {
  user_id: string;
  enabled: number;
  time: string;
  timezone: string;
  weekdays: string;
  updated_at: Timestamp;
}

export interface DigestRunsTable {
  user_id: string;
  local_date: string;
  created_at: Timestamp;
}

export interface SkillsTable {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  version: number;
  repo_path: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface SkillStoragesTable {
  owner_id: string;
  provider: string;
  connection_id: string;
  repo_id: string;
  full_name: string;
  branch: string;
  private: number;
  url: string;
  commit_sha: string | null;
  checked_at: Timestamp | null;
  error: string | null;
  /** JSON list of SkillProblem. */
  problems: string;
  created_at: Timestamp;
}

export interface SkillVersionsTable {
  skill_id: string;
  number: number;
  name: string;
  description: string;
  label: string | null;
  created_at: Timestamp;
}

export interface SkillFilesTable {
  skill_id: string;
  version: number;
  path: string;
  sha256: string;
  size: number;
}

export interface SkillContentsTable {
  owner_id: string;
  sha256: string;
  data: string;
}

export interface SkillProjectsTable {
  skill_id: string;
  project_id: string;
}

export interface ApiTokensTable {
  id: string;
  owner_id: string;
  name: string;
  scope: string;
  prefix: string;
  token_hash: string;
  created_at: Timestamp;
  last_used_at: Timestamp | null;
  expires_at: Timestamp | null;
}

export interface CloudAccountsTable {
  id: string;
  owner_id: string;
  provider: string;
  name: string;
  area_id: string | null;
  credentials_ciphertext: string;
  credentials_nonce: string;
  key_version: number;
  account_label: string | null;
  plan: string | null;
  limits_json: string;
  period_start_day: number;
  enabled: number;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface CloudSnapshotsTable {
  account_id: string;
  attempted_at: Timestamp;
  fetched_at: Timestamp | null;
  period_from: Timestamp | null;
  period_to: Timestamp | null;
  approximate: number;
  metrics_json: string;
  error: string | null;
}

export interface CloudWarningsTable {
  account_id: string;
  metric_key: string;
  period_key: string;
  level: number;
  created_at: Timestamp;
}

export interface ReleaseActionsTable {
  owner_id: string;
  key: string;
  scope: string;
  status: string;
  response: string | null;
  created_at: Timestamp;
}

export interface ReviewRulesTable {
  id: string;
  owner_id: string;
  name: string;
  repo_pattern: string;
  base_pattern: string;
  skill_id: string | null;
  active: number;
  auto_post: number;
  request_changes: number;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ReviewRunsTable {
  id: string;
  owner_id: string;
  repository_id: string;
  repo_full_name: string;
  pull_number: number;
  pull_title: string;
  rule_id: string | null;
  skill_id: string | null;
  skill_name: string | null;
  skill_version: number | null;
  head_sha: string;
  base_ref: string;
  status: string;
  step: string | null;
  error: string | null;
  report_json: string | null;
  commentable_json: string | null;
  auto_post: number;
  request_changes: number;
  posted_event: string | null;
  posted_url: string | null;
  posted_comments: number | null;
  posted_at: Timestamp | null;
  created_at: Timestamp;
  started_at: Timestamp | null;
  finished_at: Timestamp | null;
}

export interface Database {
  review_rules: ReviewRulesTable;
  review_runs: ReviewRunsTable;
  release_actions: ReleaseActionsTable;
  cloud_accounts: CloudAccountsTable;
  cloud_snapshots: CloudSnapshotsTable;
  cloud_warnings: CloudWarningsTable;
  api_tokens: ApiTokensTable;
  skills: SkillsTable;
  skill_storages: SkillStoragesTable;
  skill_versions: SkillVersionsTable;
  skill_files: SkillFilesTable;
  skill_contents: SkillContentsTable;
  skill_projects: SkillProjectsTable;
  users: UsersTable;
  sessions: SessionsTable;
  password_resets: PasswordResetsTable;
  areas: AreasTable;
  projects: ProjectsTable;
  tasks: TasksTable;
  notes: NotesTable;
  note_links: NoteLinksTable;
  note_tags: NoteTagsTable;
  inbox_items: InboxItemsTable;
  bookmarks: BookmarksTable;
  snippets: SnippetsTable;
  standup_days: StandupDaysTable;
  focus_blocks: FocusBlocksTable;
  held_mails: HeldMailsTable;
  search_index: SearchIndexTable;
  github_connections: GitHubConnectionsTable;
  github_repositories: GitHubRepositoriesTable;
  github_pull_requests: GitHubPullRequestsTable;
  github_issues: GitHubIssuesTable;
  notifications: NotificationsTable;
  notification_preferences: NotificationPreferencesTable;
  email_deliveries: EmailDeliveriesTable;
  push_subscriptions: PushSubscriptionsTable;
  digest_settings: DigestSettingsTable;
  digest_runs: DigestRunsTable;
  config_audit: ConfigAuditTable;
  identities: IdentitiesTable;
}
