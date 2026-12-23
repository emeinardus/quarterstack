// SPDX-License-Identifier: AGPL-3.0-only
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import type { PageFetcher } from "@quarterstack/core";

const MAX_BYTES = 256 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 6000;

/** Addresses a bookmark may never reach: this machine, the local network, link-local (cloud metadata), multicast, documentation ranges. */
const blocked = new BlockList();
for (const [net, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) blocked.addSubnet(net, prefix, "ipv4");
// IPv6 the other way round: only global unicast is public, without the ranges that lead somewhere else (Teredo, documentation, 6to4).
const globalIpv6 = new BlockList();
globalIpv6.addSubnet("2000::", 3, "ipv6");
for (const [net, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) blocked.addSubnet(net, prefix, "ipv6");

/** True for addresses on the public internet. An IPv4 address inside IPv6 (::ffff:10.0.0.1) is judged as the IPv4 address. */
export function isPublicAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return isPublicAddress(mapped[1]!);
  const family = isIP(address);
  if (family === 0) return false;
  if (family === 4) return !blocked.check(address, "ipv4");
  return globalIpv6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

export interface FetcherOptions {
  /** Allow private and local addresses and any port. For development and intranets only. */
  allowPrivateHosts?: boolean;
}

/** Fails with a "fetch:" message: those are safe to show. */
export const fail = (reason: string) => new Error(`fetch: ${reason}`);

/**
 * Reads a web page's title and description. The address is checked when the connection is made (not before),
 * so a name that changes its answer between check and connection cannot reach an internal address.
 */
export class WebPageFetcher implements PageFetcher {
  constructor(private readonly options: FetcherOptions = {}) {}

  async fetchMetadata(url: string): Promise<{ title: string | null; description: string | null }> {
    let target = new URL(url);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      this.checkTarget(target);
      const res = await this.get(target);
      if (res.status >= 300 && res.status < 400 && res.location) {
        try {
          target = new URL(res.location, target);
        } catch {
          throw fail("the page redirects to an invalid address");
        }
        continue;
      }
      if (res.status < 200 || res.status >= 300) throw fail(`the page answered with status ${res.status}`);
      if (!/^(text\/html|application\/xhtml\+xml)/i.test(res.contentType)) throw fail("the address is not a web page");
      return parseMetadata(res.body);
    }
    throw fail("too many redirects");
  }

  private checkTarget(u: URL) {
    checkFetchTarget(u, !!this.options.allowPrivateHosts);
  }

  private get(u: URL): Promise<{ status: number; location: string | null; contentType: string; body: string }> {
    return safeGet(u, { allowPrivateHosts: !!this.options.allowPrivateHosts, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1", userAgent: "Quarterstack-bookmark-fetcher/1", stopAtLimit: true, subject: "the page" });
  }
}

/** Throws a "fetch:" error for addresses that may not be read. */
export function checkFetchTarget(u: URL, allowPrivateHosts: boolean): void {
  if (u.protocol !== "http:" && u.protocol !== "https:") throw fail("only http and https addresses can be read");
  if (u.username || u.password) throw fail("addresses with a user name or password are not read");
  // Node does not look up an address that is already numeric, so it has to be judged here.
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!allowPrivateHosts && isIP(host) !== 0 && !isPublicAddress(host)) throw fail("the address points to a private or local network");
  if (!allowPrivateHosts && u.port && u.port !== "80" && u.port !== "443") throw fail("only the standard web ports are read");
}

export interface SafeGetOptions {
  allowPrivateHosts: boolean;
  accept: string;
  userAgent: string;
  headers?: Record<string, string>;
  maxBytes?: number;
  /** True: stop reading after maxBytes and use what came (enough for a page head). False: fail when the answer is larger. */
  stopAtLimit: boolean;
  /** Words for error messages: "the page", "the address". */
  subject?: string;
}

/** One GET request. The address is checked when the connection is made, so a name cannot switch to an internal address in between. */
export function safeGet(u: URL, o: SafeGetOptions): Promise<{ status: number; location: string | null; contentType: string; body: string }> {
  const maxBytes = o.maxBytes ?? MAX_BYTES;
  const lookup = (hostname: string, _opts: unknown, cb: (err: Error | null, addr?: string | LookupAddress[], family?: number) => void) => {
    dnsLookup(hostname, { all: true }, (err, addresses) => {
      if (err) return cb(new Error("fetch: the address could not be found"));
      const ok = addresses.filter((a) => o.allowPrivateHosts || isPublicAddress(a.address));
      if (ok.length === 0) return cb(new Error("fetch: the address points to a private or local network"));
      cb(null, ok, undefined);
    });
  };
  return new Promise((resolve, reject) => {
    const request = u.protocol === "https:" ? httpsRequest : httpRequest;
    const req = request(
      u,
      { method: "GET", lookup: lookup as never, timeout: TIMEOUT_MS, headers: { "user-agent": o.userAgent, accept: o.accept, "accept-encoding": "identity", ...o.headers } },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve({ status: res.statusCode ?? 0, location: typeof res.headers.location === "string" ? res.headers.location : null, contentType: String(res.headers["content-type"] ?? ""), body: Buffer.concat(chunks).toString("utf8") });
        };
        if ((res.statusCode ?? 0) >= 300 && (res.statusCode ?? 0) < 400) {
          res.resume();
          return finish();
        }
        res.on("data", (c: Buffer) => {
          size += c.length;
          chunks.push(c);
          if (size >= maxBytes) {
            req.destroy();
            if (o.stopAtLimit) finish();
            else if (!done) {
              done = true;
              reject(fail("the answer is too large"));
            }
          }
        });
        res.on("end", finish);
        res.on("error", () => !done && reject(fail("the connection was interrupted")));
      },
    );
    req.on("timeout", () => req.destroy(fail(`${o.subject ?? "the address"} did not answer in time`)));
    req.on("error", (err) => reject(err.message.startsWith("fetch:") ? err : fail(`${o.subject ?? "the address"} could not be reached`)));
    req.end();
  });
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1]!.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}
const clean = (s: string | undefined) => {
  const v = s ? decode(s).replace(/\s+/g, " ").trim() : "";
  return v || null;
};

// The page is written by a stranger, so each of these walks through it once and never starts over.

function withoutComments(html: string): string {
  let out = "";
  let at = 0;
  for (;;) {
    const start = html.indexOf("<!--", at);
    if (start === -1) return out + html.slice(at);
    out += html.slice(at, start);
    const end = html.indexOf("-->", start + 4);
    if (end === -1) return out;
    at = end + 3;
  }
}

/** Position after the first match of `re` (global) at or after `from`, and where it starts. */
function find(re: RegExp, text: string, from: number): { start: number; end: number; name: string } | null {
  re.lastIndex = from;
  const m = re.exec(text);
  return m ? { start: m.index, end: re.lastIndex, name: (m[1] ?? "").toLowerCase() } : null;
}

function withoutScripts(html: string): string {
  let out = "";
  let at = 0;
  for (;;) {
    const open = find(/<(script|style)\b/gi, html, at);
    if (!open) return out + html.slice(at);
    out += html.slice(at, open.start);
    const close = find(open.name === "script" ? /<\/script\s*>/gi : /<\/style\s*>/gi, html, open.end);
    if (!close) return out;
    at = close.end;
  }
}

const MAX_TAG = 5000;

/** What is written inside each `<name …>`. */
function* tags(html: string, name: string): Generator<string> {
  const re = new RegExp(`<${name}\\b`, "gi");
  for (let at = 0; ; ) {
    const open = find(re, html, at);
    if (!open) return;
    const end = html.indexOf(">", open.end);
    if (end === -1) return;
    if (end - open.end <= MAX_TAG) yield html.slice(open.end, end);
    at = end + 1;
  }
}

function titleOf(html: string): string | undefined {
  const open = find(/<title\b/gi, html, 0);
  const start = open ? html.indexOf(">", open.end) : -1;
  if (start === -1) return undefined;
  const close = find(/<\/title\s{0,20}>/gi, html, start + 1);
  return close ? html.slice(start + 1, close.start) : undefined;
}

/** Title and description from the head of a page: Open Graph first, then the plain tags. Nothing is executed or kept as markup. */
export function parseMetadata(html: string): { title: string | null; description: string | null } {
  const head = withoutScripts(withoutComments(html.slice(0, MAX_BYTES)));
  const metas = new Map<string, string>();
  for (const attrs of tags(head, "meta")) {
    const key = /\b(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    if (key && content) {
      const k = (key[1] ?? key[2])!.toLowerCase();
      if (!metas.has(k)) metas.set(k, (content[1] ?? content[2])!);
    }
  }
  const titleTag = titleOf(head);
  return { title: clean(metas.get("og:title")) ?? clean(titleTag), description: clean(metas.get("og:description")) ?? clean(metas.get("description")) };
}
