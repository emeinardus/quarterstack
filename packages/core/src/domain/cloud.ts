// SPDX-License-Identifier: AGPL-3.0-only
import type { AreaId } from "./area";
import type { CloudAccountId, UserId } from "./ids";
import type { EncryptedValue } from "../ports/infrastructure";
import type { UsageMetric } from "../ports/usage";

/** A cloud account whose usage is tracked through a provider plugin. The credentials are stored encrypted and never leave the server. */
export interface CloudAccount {
  id: CloudAccountId;
  ownerId: UserId;
  /** Id of the provider plugin, e.g. "http-json". */
  provider: string;
  name: string;
  areaId: AreaId | null;
  /** The credentials as JSON text, encrypted. */
  credentials: EncryptedValue;
  accountLabel: string | null;
  plan: string | null;
  /** Limits the person set, by metric key; they win over limits the provider reports. */
  limits: Record<string, number>;
  /** Day of the month (1–28) on which the billing period starts; periods are counted in UTC. */
  periodStartDay: number;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** The latest state of an account. A failed fetch keeps the last good numbers and records the reason. */
export interface CloudSnapshot {
  accountId: CloudAccountId;
  attemptedAt: Date;
  /** Time of the last successful fetch, or null if there has been none. */
  fetchedAt: Date | null;
  periodFrom: Date | null;
  periodTo: Date | null;
  approximate: boolean;
  metrics: UsageMetric[];
  /** Words that are safe to show; never a credential. */
  error: string | null;
}
