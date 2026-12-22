// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Runs work whose duration must not show in the answer. A server that keeps running simply does it afterwards. A
 * serverless function may be frozen once it has answered, so there the answer waits, but never less than a fixed time.
 */
export type Background = (work: () => Promise<void>) => Promise<void>;

export const afterAnswer: Background = async (work) => {
  setImmediate(() => void work().catch(() => undefined));
};

export const paddedTo = (ms: number): Background => async (work) => {
  await Promise.all([work().catch(() => undefined), new Promise((r) => setTimeout(r, ms))]);
};
