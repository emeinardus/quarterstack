import { describe, expect, it } from "vitest";
import { formatDate, localToday } from "../src/api";
import { bucketOf } from "../src/buckets";

describe("dates", () => {
  it("formats the local day, not the UTC day", () => {
    expect(localToday(new Date(2026, 11, 21, 23, 59))).toBe("2026-12-21");
    expect(localToday(new Date(2027, 0, 1, 0, 0))).toBe("2027-01-01");
    expect(localToday(new Date(2026, 2, 5))).toBe("2026-03-05");
  });
  it("shows dates in the English way by default", () => {
    expect(formatDate("2026-12-26")).toBe("26 Dec 2026");
    expect(formatDate("kaputt")).toBe("kaputt");
  });
  it("sorts tasks into overdue, today, later and undated", () => {
    const today = "2026-12-21";
    expect(bucketOf({ dueDate: "2026-12-20" }, today)).toBe("overdue");
    expect(bucketOf({ dueDate: "2026-12-21" }, today)).toBe("today");
    expect(bucketOf({ dueDate: "2026-12-22" }, today)).toBe("later");
    expect(bucketOf({ dueDate: null }, today)).toBe("none");
  });
});
