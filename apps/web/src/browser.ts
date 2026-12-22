// SPDX-License-Identifier: AGPL-3.0-only
// Things browsers offer on https and localhost only. Many instances run on plain http in a home network.

/** A random key, for example for the Idempotency-Key header. `crypto.randomUUID` does not exist on plain http. */
export function newKey(bytes = 16): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Puts a text on the clipboard; rejects when the browser does not allow it. */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  const before = document.activeElement as HTMLElement | null;
  // Everything outside of an open dialog cannot take the focus.
  (document.querySelector("dialog[open]") ?? document.body).append(area);
  area.select();
  const done = document.execCommand("copy");
  area.remove();
  before?.focus();
  if (!done) throw new Error("copying is not allowed");
}

/** Scrolls to what a link pointed at, once it is on the page. */
export const scrollHere = (el: HTMLElement | null) => el?.scrollIntoView({ block: "center" });
