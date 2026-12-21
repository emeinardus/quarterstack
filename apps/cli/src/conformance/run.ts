// SPDX-License-Identifier: AGPL-3.0-only
// Conformance suite for the API contract: drives a running backend like the web app does and checks every answer
// against contract/openapi.json. It creates data and deletes what the API allows to delete.
import { CONTRACT_JSON } from "./contract.generated";
import { violations, type Schema } from "./validate";

export interface ConformanceOptions {
  /** Address of the backend including "/api", e.g. https://deck.example.org/api */
  url: string;
  email: string;
  password: string;
  fetch?: typeof fetch;
}

export interface Check {
  name: string;
  problems: string[];
}

interface Operation {
  responses: Record<string, { content?: Record<string, { schema: Schema }> }>;
}

class Skip extends Error {}

export async function runConformance(o: ConformanceOptions): Promise<Check[]> {
  const paths = (JSON.parse(CONTRACT_JSON) as { paths: Record<string, Record<string, Operation>> }).paths;
  const http = o.fetch ?? fetch;
  const base = o.url.replace(/\/+$/, "");
  const cookies = new Map<string, string>();
  let csrf = "";
  const checks: Check[] = [];

  /** `route` is the path as written in the contract; `params` fill its placeholders. */
  async function call(method: "get" | "post" | "patch" | "delete", route: string, opts: { params?: Record<string, string>; query?: string; body?: unknown; status?: number; anonymous?: boolean; noCsrf?: boolean } = {}) {
    const path = route.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(opts.params?.[k] ?? "")).replace(/^\/api/, "");
    const headers: Record<string, string> = { accept: "application/json" };
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    if (!opts.anonymous) {
      if (cookies.size) headers.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
      if (method !== "get" && !opts.noCsrf && csrf) headers["x-csrf-token"] = csrf;
    }
    const res = await http(base + path + (opts.query ?? ""), { method: method.toUpperCase(), headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), redirect: "manual" });
    if (!opts.anonymous) {
      for (const line of res.headers.getSetCookie()) {
        const [pair] = line.split(";");
        const i = pair!.indexOf("=");
        cookies.set(pair!.slice(0, i), pair!.slice(i + 1));
      }
    }
    const text = await res.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = text;
    }
    const operation = paths[route]?.[method];
    const declared = operation && Object.keys(operation.responses).find((c) => c !== "default");
    const expected = opts.status ?? Number(declared);
    const problems: string[] = [];
    if (res.status !== expected) problems.push(`status ${res.status}, expected ${expected}`);
    else if (expected >= 400) {
      const p = body as { status?: unknown; title?: unknown } | undefined;
      if (!res.headers.get("content-type")?.includes("application/problem+json")) problems.push("error is not application/problem+json");
      else if (p?.status !== expected || typeof p.title !== "string") problems.push("problem needs status and title");
    } else {
      const schema = operation?.responses[String(expected)]?.content?.["application/json"]?.schema;
      if (schema) problems.push(...violations(schema, body).slice(0, 8));
    }
    const suffix = opts.status && opts.status >= 400 ? ` → ${opts.status}` : "";
    checks.push({ name: `${method.toUpperCase()} ${route}${suffix}`, problems });
    return body as Record<string, any>;
  }

  const id = (value: unknown): string => {
    if (typeof value !== "string") throw new Skip("an earlier answer lacks an id");
    return value;
  };
  const group = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (err) {
      checks.push({ name, problems: [err instanceof Skip ? `skipped: ${err.message}` : `failed: ${err instanceof Error ? err.message : String(err)}`] });
    }
  };

  await group("public", async () => {
    await call("get", "/api/v1/meta");
    await call("get", "/api/v1/auth/status");
    await call("get", "/api/v1/projects", { anonymous: true, status: 401 });
  });

  let signedIn = false;
  await group("sign-in", async () => {
    const login = await call("post", "/api/v1/auth/login", { body: { email: o.email, password: o.password } });
    csrf = typeof login?.csrfToken === "string" ? login.csrfToken : "";
    signedIn = !!csrf && cookies.size > 0;
    if (!signedIn) throw new Skip("sign-in failed, nothing else can be checked");
    await call("get", "/api/v1/auth/status");
    await call("get", "/api/v1/me");
    await call("get", "/api/v1/me/sessions");
  });
  if (!signedIn) return checks;

  const mark = `conformance ${Date.now().toString(36)}`;
  await group("areas", async () => {
    const area = await call("post", "/api/v1/areas", { body: { name: mark } });
    await call("patch", "/api/v1/areas/{id}", { params: { id: id(area?.id) }, body: { name: `${mark} renamed` } });
    await call("get", "/api/v1/areas");
  });

  await group("projects and tasks", async () => {
    await call("post", "/api/v1/projects", { body: {}, status: 422 });
    await call("post", "/api/v1/projects", { body: { name: mark }, noCsrf: true, status: 403 });
    await call("get", "/api/v1/projects/{id}", { params: { id: "01JXXXXXXXXXXXXXXXXXXXXXXX" }, status: 404 });
    const project = await call("post", "/api/v1/projects", { body: { name: mark } });
    const params = { id: id(project?.id) };
    await call("get", "/api/v1/projects");
    await call("get", "/api/v1/projects/{id}", { params });
    await call("patch", "/api/v1/projects/{id}", { params, body: { status: "paused" } });
    const task = await call("post", "/api/v1/tasks", { body: { projectId: params.id, title: mark, dueDate: "2030-01-31" } });
    const t = { id: id(task?.id) };
    await call("get", "/api/v1/tasks", { query: `?project=${params.id}` });
    await call("patch", "/api/v1/tasks/{id}", { params: t, body: { status: "done" } });
    await call("get", "/api/v1/tasks/{id}", { params: t });
    await call("get", "/api/v1/dashboard");
    await call("delete", "/api/v1/tasks/{id}", { params: t });
    await call("delete", "/api/v1/projects/{id}", { params });
  });

  await group("notes, search and inbox", async () => {
    const note = await call("post", "/api/v1/notes", { body: { title: mark, body: "[[Elsewhere]] #check" } });
    const n = { id: id(note?.id) };
    await call("get", "/api/v1/notes");
    await call("get", "/api/v1/notes/tags");
    await call("get", "/api/v1/notes/{id}", { params: n });
    await call("get", "/api/v1/notes/{id}/links", { params: n });
    await call("patch", "/api/v1/notes/{id}", { params: n, body: { body: "changed" } });
    await call("get", "/api/v1/search", { query: `?q=${encodeURIComponent(mark)}` });
    await call("delete", "/api/v1/notes/{id}", { params: n });
    const entry = await call("post", "/api/v1/inbox", { body: { text: mark } });
    await call("get", "/api/v1/inbox");
    await call("delete", "/api/v1/inbox/{id}", { params: { id: id(entry?.id) } });
  });

  await group("tokens", async () => {
    const made = await call("post", "/api/v1/tokens", { body: { name: mark, scope: "skills", expiresInDays: 1 } });
    await call("get", "/api/v1/tokens");
    await call("delete", "/api/v1/tokens/{id}", { params: { id: id(made?.meta?.id) } });
    await call("get", "/api/v1/skills");
  });

  await group("sign-out", async () => {
    await call("post", "/api/v1/auth/logout");
    await call("get", "/api/v1/me", { status: 401 });
  });
  return checks;
}
