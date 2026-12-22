// SPDX-License-Identifier: AGPL-3.0-only

/** Accepts what people type: deck.example.org becomes https://deck.example.org. */
export function toAddress(text: string): string {
  const v = text.trim().replace(/\/+$/, "");
  if (!v || /^[a-z]+:\/\//i.test(v)) return v;
  return /^(localhost|127\.0\.0\.1)(:|$)/.test(v) ? `http://${v}` : `https://${v}`;
}

/** Names below these belong to a hosting company or platform; nobody else can create DNS records there. */
const NOT_YOURS =
  /(^|\.)(vercel\.app|netlify\.app|pages\.dev|workers\.dev|github\.io|gitlab\.io|netcup\.net|your-server\.de|kasserver\.com|strato\.de|rzone\.de|ui-portal\.de|online-home\.de|web\.app|firebaseapp\.com|herokuapp\.com|fly\.dev|onrender\.com|up\.railway\.app|azurewebsites\.net|azurestaticapps\.net|azurecontainerapps\.io|cloudfront\.net|amazonaws\.com|run\.app|supabase\.co)$/i;

export const isForeign = (host: string) => NOT_YOURS.test(host);

/** Endings with two parts below which people register names of their own. */
const DOUBLE = /\.(co|com|org|net|gov|ac|or|ne)\.[a-z]{2}$/i;

/** example.org for deck.example.org: what browsers treat as one website. */
export function siteOf(host: string): string {
  const parts = host.split(".");
  return parts.slice(DOUBLE.test(host) ? -3 : -2).join(".");
}

/** deck.example.org → deck-api.example.org: next to the web app, so browsers keep the sign-in cookie. */
export function suggestApiAddress(webUrl: string): string {
  const host = new URL(webUrl).hostname;
  const site = siteOf(host);
  return host === site ? `https://api.${site}` : `https://${host.split(".")[0]}-api.${host.split(".").slice(1).join(".")}`;
}
