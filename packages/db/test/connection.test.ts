import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { createDb } from "../src";

const url = process.env.TEST_POSTGRES_URL;

describe.skipIf(!url)("a lost PostgreSQL connection", () => {
  const named = (name: string) => {
    const u = new URL(url!);
    u.searchParams.set("application_name", name);
    return u.toString();
  };
  const kill = async (name: string) => {
    const admin = createDb(url!);
    await sql`select pg_terminate_backend(pid) from pg_stat_activity where application_name = ${name}`.execute(admin.kysely);
    await admin.close();
    await new Promise((r) => setTimeout(r, 100));
  };

  it("does not end the process, idle or in use; the next query works", async () => {
    const lost: Error[] = [];
    const db = createDb(named("qs-lost"), { onConnectionLost: (e) => lost.push(e) });
    await sql`select 1`.execute(db.kysely);
    await kill("qs-lost");
    expect(lost).toHaveLength(1);
    const busy = sql`select pg_sleep(5)`.execute(db.kysely).catch((e) => e);
    await new Promise((r) => setTimeout(r, 200));
    await kill("qs-lost");
    expect(await busy).toBeInstanceOf(Error);
    expect((await sql<{ n: number }>`select 1 as n`.execute(db.kysely)).rows).toEqual([{ n: 1 }]);
    await db.close();
  });
});
