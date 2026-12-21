// SPDX-License-Identifier: AGPL-3.0-only
import type { ProjectId, TaskId, UserId } from "../domain/ids";
import type { Area, AreaId } from "../domain/area";
import type { Project, ProjectStatus, Task, TaskStatus } from "../domain/project";
import type { LinkedIdentity } from "../domain/identity";
import type { Session, SessionId } from "../domain/session";
import type { User } from "../domain/user";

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
  save(user: User): Promise<void>;
}

export interface SessionRepository {
  create(session: Session): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<Session | null>;
  listForUser(userId: UserId): Promise<Session[]>;
  delete(userId: UserId, id: SessionId): Promise<void>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
  deleteExpired(now: Date): Promise<number>;
}

export interface IdentityRepository {
  find(provider: string, subject: string): Promise<LinkedIdentity | null>;
  listForUser(userId: UserId): Promise<LinkedIdentity[]>;
  save(identity: LinkedIdentity): Promise<void>;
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
  dueBefore?: string;
}

export interface TaskRepository {
  findById(owner: UserId, id: TaskId): Promise<Task | null>;
  list(owner: UserId, filter: TaskFilter, page: PageRequest): Promise<Page<Task>>;
  save(task: Task): Promise<void>;
  delete(owner: UserId, id: TaskId): Promise<void>;
}
