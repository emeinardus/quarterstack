// SPDX-License-Identifier: AGPL-3.0-only
import { hash, verify } from "@node-rs/argon2";
import type { PasswordHasher } from "@quarterstack/core";

/** Argon2id with the OWASP minimum parameters (19 MiB, 2 iterations). */
export const argon2Hasher: PasswordHasher = {
  hash: (password) => hash(password, { memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
  verify: (h, password) => verify(h, password),
};
