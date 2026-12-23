// SPDX-License-Identifier: AGPL-3.0-only
import type { QuarterstackConfig } from "@quarterstack/config";
import type { Db } from "@quarterstack/db";

export { VERSION } from "@quarterstack/config";

/** What the running process knows about itself. In setup mode there is no config and no database yet. */
export type Runtime =
  | {
      mode: "ready";
      config: QuarterstackConfig;
      db: Db;
      envFile: string;
      webDir: string | null;
      /** True on platforms that own the environment (serverless): settings can be read but not written here. */
      platformOwnsEnv?: boolean;
    }
  | {
      mode: "setup";
      envFile: string;
      webDir: string | null;
      /** Names (never values) of the required keys that are still missing. */
      missing?: string[];
      /** "wizard" writes quarterstack.env; "environment" means the platform owns the variables (serverless). */
      configureVia?: "wizard" | "environment";
    };
