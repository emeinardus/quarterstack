// SPDX-License-Identifier: AGPL-3.0-only
import type { Backend } from "../adapter";
import { external } from "./external";
import { script } from "./script";
import { server } from "./server";
import { vercel } from "./vercel";

/** Every place a backend can go. A new one is a file next to this one and an entry here. */
export const BACKENDS: Backend[] = [server, vercel, script, external];
