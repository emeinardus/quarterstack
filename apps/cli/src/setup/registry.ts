// SPDX-License-Identifier: AGPL-3.0-only
import { neon } from "./databases/neon";
import { postgres } from "./databases/postgres";
import { sqlite } from "./databases/sqlite";
import { platform } from "./targets/platform";
import { repository } from "./targets/repository";
import { server } from "./targets/server";
import { vercel } from "./targets/vercel";
import type { BackendTarget, DatabaseOption } from "./types";

/**
 * The plugins the wizard offers. Adding a platform or database provider means adding one file and
 * listing it here; nothing else in Quarterdeck changes. Order is alphabetical after the generic ones,
 * so no provider is favoured.
 */
export const TARGETS: BackendTarget[] = [server, platform, repository, vercel];
export const DATABASES: DatabaseOption[] = [sqlite, postgres, neon];
