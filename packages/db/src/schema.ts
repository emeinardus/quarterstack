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
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface SessionsTable {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent: string | null;
  expires_at: Timestamp;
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

export interface ConfigAuditTable {
  id: string;
  user_id: string | null;
  key: string;
  action: string;
  created_at: Timestamp;
}

export interface Database {
  users: UsersTable;
  sessions: SessionsTable;
  areas: AreasTable;
  projects: ProjectsTable;
  tasks: TasksTable;
  notes: NotesTable;
  search_index: SearchIndexTable;
  config_audit: ConfigAuditTable;
  identities: IdentitiesTable;
}
