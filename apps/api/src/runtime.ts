// SPDX-License-Identifier: AGPL-3.0-only
import type { QuarterdeckConfig } from "@quarterdeck/config";
import type { Db } from "@quarterdeck/db";

export { VERSION } from "@quarterdeck/config";

/** What the running process knows about itself. In setup mode there is no config and no database yet. */
export type Runtime =
  | {
      mode: "ready";
      config: QuarterdeckConfig;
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
      /** "wizard" writes quarterdeck.env; "environment" means the platform owns the variables (serverless). */
      configureVia?: "wizard" | "environment";
    };
