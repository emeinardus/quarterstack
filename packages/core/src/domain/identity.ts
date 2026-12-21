// SPDX-License-Identifier: AGPL-3.0-only
import type { UserId } from "./ids";

/** What an external sign-in provider (OIDC, GitHub, …) tells us about a person. */
export interface ExternalIdentity {
  /** Provider id, e.g. "oidc" or "github". */
  provider: string;
  /** Stable id of the person at the provider ("sub" in OIDC). */
  subject: string;
  email: string | null;
  /** Only verified e-mails are used to link an existing account. */
  emailVerified: boolean;
  name: string | null;
}

export interface LinkedIdentity {
  id: string;
  userId: UserId;
  provider: string;
  subject: string;
  email: string | null;
  createdAt: Date;
}
