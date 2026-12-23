// SPDX-License-Identifier: AGPL-3.0-only
import type { Io } from "../commands";
import { runConformance } from "./run";

const USAGE = `Usage: qs conformance <api address> --email <address> [--password-env <NAME>]
The password is read from the environment variable QS_PASSWORD (or the one named).
It creates and deletes data: use a test instance and an account made for it.`;

export async function conformanceCommand(io: Io, args: string[], env: NodeJS.ProcessEnv, fetcher?: typeof fetch): Promise<number> {
  const option = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const url = args[0] && !args[0].startsWith("--") ? args[0] : undefined;
  const email = option("--email");
  const password = env[option("--password-env") ?? "QS_PASSWORD"];
  if (!url || !email || !password) return io.err(USAGE), 1;
  const checks = await runConformance({ url, email, password, fetch: fetcher });
  for (const c of checks) {
    io.out(`${c.problems.length ? "✗" : "✓"} ${c.name}`);
    for (const p of c.problems) io.out(`    ${p}`);
  }
  const failed = checks.filter((c) => c.problems.length).length;
  io.out(failed ? `${failed} of ${checks.length} checks failed.` : `All ${checks.length} checks passed.`);
  return failed ? 1 : 0;
}
