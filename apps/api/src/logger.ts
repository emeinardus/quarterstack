// SPDX-License-Identifier: AGPL-3.0-only
import pino from "pino";
import { SECRET_KEYS } from "@quarterdeck/config";

export type AppLogger = pino.Logger;

export function createLogger(level = "info", pretty = false): AppLogger {
  const secretPaths = [...SECRET_KEYS].flatMap((k) => [k, `*.${k}`]);
  return pino({
    level,
    base: { app: "quarterdeck" },
    redact: { paths: [...secretPaths, "req.headers.authorization", "req.headers.cookie", "*.password", "*.token"], censor: "[redacted]" },
    ...(pretty && { transport: undefined }),
  });
}
