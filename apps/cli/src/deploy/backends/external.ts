// SPDX-License-Identifier: AGPL-3.0-only
import { backend } from "../adapter";

/** Runs somewhere and is updated there; only its address matters here. */
export const external = backend({ type: "external", label: "It runs already and is updated elsewhere", fields: {}, servesWebApp: true, keepsRunning: () => true });
