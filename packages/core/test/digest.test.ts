import { describe, expect, it } from "vitest";
import { isDue, isTimeZone, localMoment, parseTime, renderDigest, type DigestContent, type DigestSettings, type UserId } from "../src";

const settings = (extra: Partial<DigestSettings> = {}): DigestSettings => ({ userId: "u" as UserId, enabled: true, time: "07:30", timezone: "Europe/Berlin", weekdays: [1, 2, 3, 4, 5], updatedAt: null, ...extra });

describe("digest schedule", () => {
  it("reads the local date, time and weekday in a time zone", () => {
    expect(localMoment(new Date("2026-12-21T07:00:00Z"), "Europe/Berlin")).toEqual({ date: "2026-12-21", minutes: 8 * 60, weekday: 1 });
    // The date changes earlier in New Zealand.
    expect(localMoment(new Date("2026-12-21T12:00:00Z"), "Pacific/Auckland")).toEqual({ date: "2026-12-22", minutes: 60, weekday: 2 });
    expect(localMoment(new Date("2026-12-21T02:00:00Z"), "America/Los_Angeles").date).toBe("2026-12-20");
  });

  it("follows daylight saving time", () => {
    // Berlin switches on 2026-03-29 at 01:00 UTC: before it is UTC+1, after it UTC+2.
    expect(localMoment(new Date("2026-03-29T00:30:00Z"), "Europe/Berlin").minutes).toBe(90);
    expect(localMoment(new Date("2026-03-29T01:30:00Z"), "Europe/Berlin").minutes).toBe(210);
  });

  it("checks names and times", () => {
    expect(isTimeZone("Europe/Berlin")).toBe(true);
    expect(isTimeZone("Mars/Olympus")).toBe(false);
    expect(parseTime("07:30")).toBe(450);
    expect(parseTime("24:00")).toBeNull();
    expect(parseTime("7:30")).toBeNull();
  });

  it("is due from its time, on its weekdays, until the catch-up window ends", () => {
    const at = (iso: string) => isDue(settings(), new Date(iso)).due;
    expect(at("2026-12-21T06:29:00Z")).toBe(false); // 07:29 in Berlin
    expect(at("2026-12-21T06:30:00Z")).toBe(true); // 07:30
    expect(at("2026-12-21T09:29:00Z")).toBe(true); // 10:29
    expect(at("2026-12-21T09:30:00Z")).toBe(false); // 10:30: too late
    expect(at("2026-12-26T06:30:00Z")).toBe(false); // Saturday
    expect(isDue(settings({ enabled: false }), new Date("2026-12-21T06:30:00Z")).due).toBe(false);
  });
});

const content = (extra: Partial<DigestContent> = {}): DigestContent => ({
  date: "2026-12-21", overdue: [], overdueTotal: 0, dueToday: [], dueTodayTotal: 0, assigned: [], assignedTotal: 0, openPullRequests: [], openPullRequestsTotal: 0, mergedYesterday: 0, ...extra,
});

describe("digest text", () => {
  it("says nothing when there is nothing to say", () => {
    expect(renderDigest(content(), "de")).toBeNull();
  });

  it("lists sections that have entries and counts what is not shown", () => {
    const d = renderDigest(content({ overdue: [{ title: "Impressum", dueDate: "2026-12-18" }], overdueTotal: 3, mergedYesterday: 1 }), "de")!;
    expect(d.title).toBe("Dein Tagesüberblick, 21.12.2026");
    expect(d.body).toBe("Überfällig (3)\n• Impressum (fällig 2026-12-18)\n… und 2 weitere\n\nGestern gemergt: 1 Pull Request");
    const en = renderDigest(content({ dueToday: [{ title: "Ship" }], dueTodayTotal: 1 }), "en")!;
    expect(en.title).toBe("Your daily digest, 2026-12-21");
    expect(en.body).toBe("Due today (1)\n• Ship");
  });
});
