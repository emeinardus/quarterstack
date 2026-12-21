// SPDX-License-Identifier: AGPL-3.0-only
import type { AreaId } from "./area";
import type { ProjectId, TaskId, UserId } from "./ids";

export const PROJECT_STATUSES = ["active", "planned", "paused", "archived"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export interface Project {
  id: ProjectId;
  ownerId: UserId;
  /** Area the project belongs to; its branding applies to the project. Null: no area. */
  areaId: AreaId | null;
  name: string;
  description: string | null;
  status: ProjectStatus;
  startDate: string | null; // ISO date
  targetDate: string | null; // ISO date
  createdAt: Date;
  updatedAt: Date;
}

export const TASK_STATUSES = ["open", "in_progress", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_PRIORITIES = ["low", "medium", "high"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export interface Task {
  id: TaskId;
  ownerId: UserId;
  projectId: ProjectId;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  githubIssueId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
