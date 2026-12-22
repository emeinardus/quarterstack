// SPDX-License-Identifier: AGPL-3.0-only
import { t } from "./i18n";
// Browser side of web push: support check, key conversion, device label and the subscribe flow.

export interface PushDevice {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastSuccessAt: string | null;
  failures: number;
  fingerprint: string;
}

export type PushInfo = { enabled: false; subscriptions: [] } | { enabled: true; publicKey: string; subscriptions: PushDevice[] };

/** The browser can do push at all. (On iPhone and iPad this needs the app added to the Home Screen.) */
export function pushSupported(env: { serviceWorker?: unknown; PushManager?: unknown; Notification?: unknown } = globalThis as never): boolean {
  const nav = (globalThis as { navigator?: object }).navigator;
  return !!nav && "serviceWorker" in nav && !!env.PushManager && !!env.Notification;
}

/** Turns the base64url VAPID key into the bytes `pushManager.subscribe` wants. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Same fingerprint as the server computes: first 16 hex digits of SHA-256 of the endpoint. */
export async function endpointFingerprint(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

/** A short name for this browser, e.g. "Firefox on Linux". Only a label for the person; never used to decide anything. */
export function deviceLabel(ua: string): string {
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) || /CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux|X11/.test(ua) ? "Linux" : "";
  return os ? t(`${browser} on ${os}`, `${browser} auf ${os}`) : browser;
}

/** The subscription of this browser, if any. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Asks for permission and subscribes this browser; returns what the server needs. Throws an error with a message for the person. */
export async function subscribeThisBrowser(publicKey: string): Promise<{ endpoint: string; keys: { p256dh: string; auth: string }; userAgent: string }> {
  if (Notification.permission === "denied") throw new Error(t("Notifications are blocked for this page in the browser. Allow them in the browser’s site settings.", "Benachrichtigungen sind für diese Seite im Browser blockiert. Erlaube sie in den Seiteneinstellungen des Browsers."));
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error(t("Without permission the browser cannot show push messages.", "Ohne Erlaubnis kann der Browser keine Push-Nachrichten zeigen."));
  const reg = await navigator.serviceWorker.ready;
  // A subscription made with an older key cannot be reused: start clean.
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  let sub: PushSubscription;
  try {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  } catch {
    throw new Error(t("The browser could not sign up with the push service. Check the connection and try again.", "Der Browser konnte sich beim Push-Dienst nicht anmelden. Prüfe die Verbindung und versuche es noch einmal."));
  }
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error(t("The browser delivered incomplete push data.", "Der Browser hat unvollständige Push-Daten geliefert."));
  return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth }, userAgent: deviceLabel(navigator.userAgent) };
}

/** Ends this browser's subscription. The push service then reports it as gone, and the server removes it. */
export async function dropSubscription(): Promise<void> {
  try {
    await (await currentSubscription())?.unsubscribe();
  } catch {
    // no push in this browser
  }
}
