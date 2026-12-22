// SPDX-License-Identifier: AGPL-3.0-only
import { neon } from "./databases/neon";
import { postgres } from "./databases/postgres";
import { sqlite } from "./databases/sqlite";
import type { DatabaseOption } from "./types";

/**
 * The databases the wizard offers. Where backend and web app can go are lists of their own
 * (deploy/backends, deploy/frontends).
 */
export const DATABASES: DatabaseOption[] = [sqlite, postgres, neon];
