// SPDX-License-Identifier: AGPL-3.0-only
import type { Task } from "./api";

type Bucket = "overdue" | "today" | "later" | "none";
export const BUCKETS: { id: Bucket; title: string }[] = [
  { id: "overdue", title: "Überfällig" },
  { id: "today", title: "Heute" },
  { id: "later", title: "Demnächst" },
  { id: "none", title: "Ohne Datum" },
];

export function bucketOf(t: Pick<Task, "dueDate">, today: string): Bucket {
  if (!t.dueDate) return "none";
  return t.dueDate < today ? "overdue" : t.dueDate === today ? "today" : "later";
}
