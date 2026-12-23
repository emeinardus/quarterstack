import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StandupHistoryService, ulid, type Crypto, type GitHubClient, type GitHubConnection, type StandupEntry, type TrackedRepo, type User, type UserId } from "@quarterstack/core";
import { createDb, migrateToLatest, PERSON_TABLES, SqlDashboardRepository, SqlGitHubDataRepository, SqlProjectRepository, SqlReviewRunRepository, SqlStandupRepository, SqlTaskRepository, SqlUserRepository, TRANSFER_TABLES, type Db } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

const crypto = { encrypt: () => ({}), decrypt: () => "token" } as unknown as Crypto;

describe.each(dialects)("standup history on %s", (_name, url) => {
  let db: Db;
  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
  });
  afterAll(async () => db.close());

  async function setup(timezone = "Europe/Berlin") {
    // Late in the evening UTC it is already the next day in Berlin.
    let now = new Date("2026-03-10T23:30:00Z");
    const user: User = { id: ulid() as UserId, email: `s-${ulid()}@example.org`, name: "S", role: "member", passwordHash: "x", timezone, createdAt: now, updatedAt: now };
    await new SqlUserRepository(db).save(user);
    const projectId = ulid();
    await new SqlProjectRepository(db).save({ id: projectId, ownerId: user.id, areaId: null, name: "P", slug: "p", description: null, color: null, status: "active", createdAt: now, updatedAt: now } as never);
    const tasks = new SqlTaskRepository(db);
    const task = async (id: string, title: string, status: string, at: string) => tasks.save({ id, ownerId: user.id, projectId, title, description: null, status, priority: "medium", dueDate: null, githubIssueId: null, createdAt: new Date(at), updatedAt: new Date(at) } as never);
    const commits: { sha: string; title: string; at: Date; url: string }[] = [];
    const asked: { author: string }[] = [];
    let broken = false;
    const client = {
      async listCommits(_t: string, _r: string, o: { author: string; since: Date; until: Date }) {
        asked.push(o);
        if (broken) throw new Error("down");
        return commits.filter((c) => c.at >= o.since && c.at <= o.until);
      },
    } as unknown as GitHubClient;
    const connection = { id: "c", login: "ana", expiresAt: null, token: {} } as unknown as GitHubConnection;
    const repos = [{ connectionId: "c", fullName: "ana/site", archived: false, createdAt: new Date("2026-01-01") } as unknown as TrackedRepo];
    const service = new StandupHistoryService(new SqlStandupRepository(db), new SqlDashboardRepository(db), new SqlGitHubDataRepository(db), { list: async () => [connection] } as never, { list: async () => repos } as never, new SqlReviewRunRepository(db), client, crypto, { now: () => now }, async () => timezone);
    return { user, task, commits, repos, asked, service, at: (iso: string) => (now = new Date(iso)), breakGitHub: (b: boolean) => (broken = b) };
  }
  const titles = (entries: StandupEntry[]) => entries.map((e) => `${e.kind}:${e.text}`);

  it("counts days in the person's time zone, and an empty day is an entry of its own", async () => {
    const s = await setup();
    s.commits.push({ sha: "1", title: "Late work", at: new Date("2026-03-10T23:10:00Z"), url: "u" }, { sha: "2", title: "Monday", at: new Date("2026-03-09T10:00:00Z"), url: "u" });
    const { today, days } = await s.service.list(s.user.id, { days: 3 });
    expect(today).toBe("2026-03-11");
    expect(days.map((d) => [d.date, titles(d.entries)])).toEqual([["2026-03-11", ["commit:Late work"]], ["2026-03-10", []], ["2026-03-09", ["commit:Monday"]]]);
    const older = await s.service.list(s.user.id, { days: 2, before: "2026-03-09" });
    expect(older.days.map((d) => d.date)).toEqual(["2026-03-08", "2026-03-07"]);
    await expect(s.service.list(s.user.id, { days: 32 })).rejects.toThrow();
    await expect(s.service.list(s.user.id, { before: "yesterday" })).rejects.toThrow();
  });

  it("keeps a day as it was, also when the task changes later", async () => {
    const s = await setup();
    const id = ulid();
    s.at("2026-03-10T12:00:00Z");
    await s.task(id, "Ship it", "done", "2026-03-10T11:00:00Z");
    await s.service.list(s.user.id, { days: 1 });
    s.at("2026-03-12T12:00:00Z");
    await s.task(id, "Ship it", "in_progress", "2026-03-12T11:00:00Z");
    const { days } = await s.service.list(s.user.id, { days: 3 });
    expect(days.map((d) => titles(d.entries))).toEqual([["in_progress:Ship it"], [], ["done:Ship it"]]);
    const before = s.asked.length;
    s.at("2026-03-12T12:01:00Z");
    await s.service.list(s.user.id, { days: 3 });
    expect(s.asked.length).toBe(before); // everything saved: GitHub is not asked again
    await s.service.list(s.user.id, { days: 3, refresh: true });
    expect(s.asked.length).toBe(before + 1);
  });

  it("finds commits that were pushed later, and those of a repository chosen later", async () => {
    const s = await setup();
    s.at("2026-03-10T12:00:00Z");
    await s.service.list(s.user.id, { days: 3 });
    s.commits.push({ sha: "1", title: "Written yesterday", at: new Date("2026-03-09T10:00:00Z"), url: "u" });
    s.at("2026-03-10T12:30:00Z");
    expect((await s.service.list(s.user.id, { days: 3 })).days[1]!.entries).toEqual([]);
    s.repos.push({ ...s.repos[0]!, fullName: "ana/api", createdAt: new Date("2026-03-10T12:20:00Z") });
    expect((await s.service.list(s.user.id, { days: 3 })).days[1]!.entries).toHaveLength(2);
    s.commits[0] = { ...s.commits[0]!, sha: "rebased" };
    s.at("2026-03-10T14:00:00Z");
    expect((await s.service.list(s.user.id, { days: 3 })).days[1]!.entries.map((e) => e.id)).toEqual(["rebased", "rebased"]);
  });

  it("shows the rest when GitHub is away, and asks again later", async () => {
    const s = await setup();
    s.commits.push({ sha: "1", title: "Fix", at: new Date("2026-03-09T10:00:00Z"), url: "u" });
    s.breakGitHub(true);
    const first = await s.service.list(s.user.id, { days: 3 });
    expect(first.days.every((d) => !d.complete)).toBe(true);
    s.breakGitHub(false);
    const second = await s.service.list(s.user.id, { days: 3 });
    expect(second.days[2]).toMatchObject({ complete: true, entries: [{ kind: "commit", text: "Fix", ref: "ana/site" }] });
  });

  it("the scheduler saves the day before, once", { timeout: 60_000 }, async () => {
    const s = await setup();
    const saved = async () => (await new SqlStandupRepository(db).list(s.user.id, ["2026-03-10"])).length;
    for (let i = 0; i < 500 && !(await saved()); i++) await s.service.saveDue();
    expect(await saved()).toBe(1);
    const first = (await new SqlStandupRepository(db).list(s.user.id, ["2026-03-10"]))[0]!.savedAt;
    s.at("2026-03-10T23:50:00Z");
    await s.service.saveDue();
    expect((await new SqlStandupRepository(db).list(s.user.id, ["2026-03-10"]))[0]!.savedAt).toEqual(first);
  });
});

it("the personal export knows every table", () => {
  expect(Object.keys(PERSON_TABLES).sort()).toEqual([...TRANSFER_TABLES].sort());
});
