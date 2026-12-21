// SPDX-License-Identifier: AGPL-3.0-only

export interface RuntimeConfig {
  apiUrl: string;
  version: string;
  setupMode: boolean;
  features: Record<string, boolean>;
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly title: string, readonly detail?: string) {
    super(detail ?? title);
  }
}

/** The web bundle carries no build-time environment; it asks the server where the API is. */
export async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  const res = await fetch("/config.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`config.json: ${res.status}`);
  return res.json();
}

export async function api<T>(base: string, path: string, init: RequestInit & { json?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(`${base}${path}`, {
    credentials: "include",
    ...rest,
    headers: { ...(json !== undefined && { "content-type": "application/json" }), ...headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const body = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, body?.title ?? res.statusText, body?.detail);
  return body as T;
}
