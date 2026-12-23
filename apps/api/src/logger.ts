// SPDX-License-Identifier: AGPL-3.0-only
import pino from "pino";
import { SECRET_KEYS } from "@quarterstack/config";

export type AppLogger = pino.Logger;

/**
 * Structured JSON logs. Where they go is the operator's choice (LOG_DESTINATION); Quarterstack itself
 * sends nothing to any vendor and has no telemetry.
 */
export function createLogger(level = "info", destination = "stdout"): AppLogger {
  const secretPaths = [...SECRET_KEYS].flatMap((k) => [k, `*.${k}`]);
  const options: pino.LoggerOptions = {
    level,
    base: { app: "quarterstack" },
    redact: { paths: [...secretPaths, "req.headers.authorization", "req.headers.cookie", "*.password", "*.token"], censor: "[redacted]" },
  };
  if (destination.startsWith("file:")) {
    return pino(options, pino.destination({ dest: destination.slice(5), mkdir: true, sync: false }));
  }
  return pino(options);
}
