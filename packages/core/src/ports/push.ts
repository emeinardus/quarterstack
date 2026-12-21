// SPDX-License-Identifier: AGPL-3.0-only
import type { PushSubscriptionId, UserId } from "../domain/ids";
import type { PushPayload, PushResult, PushSubscription, PushTarget } from "../domain/push";

export interface PushSubscriptionRepository {
  /** Same person and endpoint: the keys and label are replaced and the failure count starts over. Returns the stored subscription. */
  upsert(subscription: PushSubscription): Promise<PushSubscription>;
  listForUser(owner: UserId): Promise<PushSubscription[]>;
  count(owner: UserId): Promise<number>;
  findByEndpoint(owner: UserId, endpoint: string): Promise<PushSubscription | null>;
  delete(owner: UserId, id: PushSubscriptionId): Promise<boolean>;
  /** The push service reported the subscription gone. */
  deleteById(id: PushSubscriptionId): Promise<void>;
  recordSuccess(id: PushSubscriptionId, at: Date): Promise<void>;
  /** Adds one failure and returns the count afterwards. */
  recordFailure(id: PushSubscriptionId): Promise<number>;
}

/** Sends one message to one subscription. Never throws; a refused or unreachable service is a result. */
export interface PushSender {
  send(target: PushTarget, payload: PushPayload): Promise<PushResult>;
}

/** What the notification service needs: "push this to the person's devices". Never throws. */
export interface PushDelivery {
  deliver(userId: UserId, payload: PushPayload): Promise<void>;
}
