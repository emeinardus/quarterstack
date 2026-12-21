// SPDX-License-Identifier: AGPL-3.0-only
import type { Task } from "./api";
import { t } from "./i18n";

type Bucket = "overdue" | "today" | "later" | "none";
export const BUCKETS: { id: Bucket; title: string }[] = [
  { id: "overdue", title: t("Overdue", "Überfällig") },
  { id: "today", title: t("Today", "Heute") },
  { id: "later", title: t("Upcoming", "Demnächst") },
  { id: "none", title: t("No date", "Ohne Datum") },
];

export function bucketOf(t: Pick<Task, "dueDate">, today: string): Bucket {
  if (!t.dueDate) return "none";
  return t.dueDate < today ? "overdue" : t.dueDate === today ? "today" : "later";
}
