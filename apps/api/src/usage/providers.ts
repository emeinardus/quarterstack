// SPDX-License-Identifier: AGPL-3.0-only
import type { UsageProvider, UsageProviderField, UsageReport } from "@quarterdeck/core";
import { safeGet, checkFetchTarget } from "../web/page-fetcher";
import { parseMetricLines, readPath, toMetric } from "./metric-lines";

const MAX_BYTES = 1024 * 1024;

/** Header names a person may set. Anything that changes how the request is framed or routed is refused. */
const HEADER_NAME = /^[A-Za-z][A-Za-z0-9-]{0,39}$/;
const FORBIDDEN_HEADERS = new Set(["host", "content-length", "content-type", "transfer-encoding", "connection", "upgrade", "te", "trailer", "expect", "proxy-authorization", "cookie"]);

/**
 * Works with any service that answers a GET request with JSON: you tell it which numbers to read.
 * Redirects are not followed, so a key in a header can never be sent to another address.
 */
export function httpJsonProvider(options: { allowPrivateHosts: boolean }): UsageProvider {
  const fields: UsageProviderField[] = [
    { key: "url", label: "Address (URL) that returns JSON", secret: false, required: true, help: "https://… ; the server calls it with GET. Put no key in the address; use the header below." },
    { key: "headerName", label: "Header name (optional)", secret: false, required: false, help: "e.g. Authorization or X-Api-Key" },
    { key: "headerValue", label: "Header value (optional)", secret: true, required: false, help: "e.g. Bearer <token>; stored encrypted, never shown again" },
    { key: "metrics", label: "Numbers to read", secret: false, required: true, multiline: true, help: "One per line: key | label | unit | path | limit (limit optional). Path like data.usage.bandwidth or items[0].used" },
  ];
  async function read(c: Record<string, string>): Promise<UsageReport> {
    const lines = parseMetricLines(c.metrics ?? "", "path");
    let url: URL;
    try {
      url = new URL(c.url ?? "");
    } catch {
      throw new Error("the address is not a valid URL");
    }
    checkFetchTarget(url, options.allowPrivateHosts);
    const headers: Record<string, string> = {};
    if (c.headerName || c.headerValue) {
      const name = c.headerName ?? "";
      if (!HEADER_NAME.test(name) || FORBIDDEN_HEADERS.has(name.toLowerCase())) throw new Error("the header name is not allowed");
      if (!c.headerValue || /[\r\n\0]/.test(c.headerValue)) throw new Error("the header value is empty or contains line breaks");
      headers[name] = c.headerValue;
    }
    const res = await safeGet(url, { allowPrivateHosts: options.allowPrivateHosts, accept: "application/json", userAgent: "Quarterdeck-usage/1", headers, maxBytes: MAX_BYTES, stopAtLimit: false });
    if (res.status >= 300 && res.status < 400) throw new Error("the address redirects; enter the final address");
    if (res.status === 401 || res.status === 403) throw new Error(`the service refused access (status ${res.status}); check the header`);
    if (res.status < 200 || res.status >= 300) throw new Error(`the service answered with status ${res.status}`);
    let json: unknown;
    try {
      json = JSON.parse(res.body);
    } catch {
      throw new Error("the answer is not JSON");
    }
    return { approximate: false, metrics: lines.map((l) => toMetric(l, readPath(json, l.source))) };
  }
  return {
    id: "http-json",
    displayName: "JSON endpoint",
    fields,
    async test(c) {
      try {
        await read(c);
        return { ok: true as const, accountLabel: new URL(c.url!).host };
      } catch (e) {
        return { ok: false as const, error: e instanceof Error ? e.message.replace(/^fetch: /, "") : "the check failed" };
      }
    },
    async fetchUsage(c) {
      try {
        return await read(c);
      } catch (e) {
        throw e instanceof Error ? new Error(e.message.replace(/^fetch: /, "")) : e;
      }
    },
  };
}

/** For services without an API: you enter the numbers yourself and change them when you like. */
export function manualProvider(): UsageProvider {
  function read(c: Record<string, string>): UsageReport {
    const lines = parseMetricLines(c.metrics ?? "", "value");
    return {
      approximate: true,
      metrics: lines.map((l) => {
        const v = Number(l.source.replace(/,/g, "."));
        if (!Number.isFinite(v)) throw new Error(`${l.key}: "${l.source.slice(0, 30)}" is not a number`);
        return toMetric(l, v);
      }),
    };
  }
  return {
    id: "manual",
    displayName: "Manual",
    fields: [{ key: "metrics", label: "Numbers", secret: false, required: true, multiline: true, help: "One per line: key | label | unit | value | limit (limit optional). Edit the account to update the values." }],
    async test(c) {
      try {
        read(c);
        return { ok: true as const };
      } catch (e) {
        return { ok: false as const, error: e instanceof Error ? e.message : "the check failed" };
      }
    },
    async fetchUsage(c) {
      return read(c);
    },
  };
}
