// SPDX-License-Identifier: AGPL-3.0-only
import { CONFIG_KEYS, configSchema, INSTANCE_KEYS, loadConfig, SECRET_KEYS } from "@quarterstack/config";
import { parse } from "yaml";
import { z } from "zod";
import type { Backend, Frontend } from "./adapter";
import { BACKENDS } from "./backends";
import { FRONTENDS, WITH_BACKEND } from "./frontends";

/**
 * quarterstack.yaml: what an operations repository says about its instance. It names a version, where the web app
 * and the backend live, and settings that are not secret. It contains no Quarterstack code and no secret.
 */
const address = z
  .string()
  .url()
  .refine((u) => /^https:\/\//.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)([:/]|$)/.test(u), "must start with https://")
  .transform((u) => u.replace(/\/+$/, ""));

/** Only a site of its own: the web app expects to be at the top of its address. */
const siteAddress = address.refine((u) => new URL(u).pathname === "/", "must be an address of its own such as https://deck.example.org, without a path");

/** One object per listed place, chosen by `type`; what is allowed next to it is up to the place. */
function places(list: { type: string; fields: z.ZodRawShape }[], url: z.ZodTypeAny) {
  const options = list.map((p) => z.object({ type: z.literal(p.type), url, ...p.fields }).strict());
  return z.discriminatedUnion("type", options as unknown as [z.ZodObject<{ type: z.ZodLiteral<string> }>, ...z.ZodObject<{ type: z.ZodLiteral<string> }>[]]) as unknown as z.ZodType<PlaceSpec, z.ZodTypeDef, unknown>;
}

/** The fields of a place are checked by its own schema and only read by the place itself. */
export type PlaceSpec = { type: string; url: string } & Record<string, unknown>;

export const VERSION_PATTERN = /^(edge|\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?)$/;

const specSchema = z
  .object({
    version: z.string().regex(VERSION_PATTERN, "must be a version such as 1.4.0, or edge"),
    source: z.string().regex(/^[\w.-]+\/[\w.-]+$/, "must look like owner/name").default(defaultSource()),
    frontend: places(FRONTENDS, siteAddress),
    backend: places(BACKENDS, address),
    settings: z.record(z.union([z.string(), z.number(), z.boolean()]).transform(String)).default({}),
  })
  .strict();

export type Spec = z.infer<typeof specSchema>;

export class SpecError extends Error {}

/** The repository releases come from, unless quarterstack.yaml names a fork: the one the source notice points to. */
export function defaultSource(): string {
  return new URL(configSchema._def.schema.shape.QS_SOURCE_URL._def.defaultValue()).pathname.slice(1);
}

/** Set by qs itself from the two addresses, so they cannot contradict them. */
export const DERIVED_KEYS = ["QS_PUBLIC_URL", "QS_API_URL", "CORS_ORIGINS", "SCHEDULER"];

export function parseSpec(text: string): Spec {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (err) {
    throw new SpecError(`quarterstack.yaml cannot be read: ${(err as Error).message}`);
  }
  const r = specSchema.safeParse(raw ?? {});
  if (!r.success) throw new SpecError(["quarterstack.yaml is not valid:", ...r.error.issues.map((i) => `  ${i.path.join(".") || "file"}: ${i.message}`)].join("\n"));
  const problems: string[] = [];
  if (oneAddress(r.data)) {
    if (!backendOf(r.data).servesWebApp) problems.push(`  frontend.type: a backend of type ${r.data.backend.type} cannot show the web app itself; choose another place for it.`);
    if (r.data.frontend.url !== r.data.backend.url) problems.push("  frontend.url and backend.url have to be the same with frontend.type: backend.");
  }
  for (const key of Object.keys(r.data.settings)) {
    if (SECRET_KEYS.has(key)) problems.push(`  settings.${key} is a secret. Remove it here (and change it, it is in the history now) and add it as the repository secret ${secretName(key)}.`);
    else if (DERIVED_KEYS.includes(key)) problems.push(`  settings.${key} follows from the addresses of frontend and backend; remove it.`);
    else if (!CONFIG_KEYS.includes(key)) problems.push(`  settings.${key} is not a setting Quarterstack knows.`);
  }
  if (problems.length) throw new SpecError(["quarterstack.yaml is not valid:", ...problems].join("\n"));
  return r.data;
}

/** GitHub reserves names that start with GITHUB_ for itself, so those get a prefix. */
export const secretName = (key: string) => (key.startsWith("GITHUB_") ? `QS_${key}` : key);

/** Every route of the API is below /api. */
export const apiUrl = (backendUrl: string) => (new URL(backendUrl).pathname === "/" ? `${backendUrl}/api` : backendUrl);

/** Secrets of a workflow run (as JSON in QS_SECRETS) or, on one's own machine, plain environment variables. */
export function readSecrets(env: NodeJS.ProcessEnv): Record<string, string> {
  const given = env.QS_SECRETS ? (JSON.parse(env.QS_SECRETS) as Record<string, string>) : {};
  const all: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...env, ...given })) if (v) all[k] = v;
  return all;
}

/** The environment of the backend: settings, secrets and what follows from the addresses. */
export function backendEnv(spec: Spec, secrets: Record<string, string>): Record<string, string> {
  const values: Record<string, string> = { ...spec.settings };
  for (const key of new Set([...SECRET_KEYS, ...INSTANCE_KEYS])) {
    const v = secrets[secretName(key)];
    if (v) values[key] = v;
  }
  // The licence asks for a link to the code that really runs.
  if (spec.source !== defaultSource()) values.QS_SOURCE_URL ??= `https://github.com/${spec.source}`;
  const place = backendOf(spec);
  return {
    ...place.defaults,
    ...values,
    QS_PUBLIC_URL: spec.frontend.url,
    ...(!oneAddress(spec) && { QS_API_URL: apiUrl(spec.backend.url), CORS_ORIGINS: new URL(spec.frontend.url).origin }),
    ...(!place.keepsRunning(spec.backend) && { SCHEDULER: "off" }),
  };
}

export const backendOf = (spec: Spec): Backend => BACKENDS.find((b) => b.type === spec.backend.type)!;
export const frontendOf = (spec: Spec): Frontend => FRONTENDS.find((f) => f.type === spec.frontend.type)!;
export const oneAddress = (spec: Spec) => spec.frontend.type === WITH_BACKEND;

/** Checks the environment before anything is changed. Keys the platform already has count as given. */
export function checkEnv(values: Record<string, string>, present: Set<string>): string[] {
  const r = loadConfig({ env: values, envFile: "quarterstack.env", fileExists: () => false });
  if (r.status === "ok") return [];
  const missing = r.status === "setup" ? r.missing : [];
  return [
    ...missing.filter((k) => !present.has(k)).map((k) => `${k} is missing: add the repository secret ${secretName(k)}`),
    ...r.errors.filter((e) => !(present.has(e.key) && !values[e.key]) && !missing.includes(e.key)).map((e) => `${e.key}: ${e.message}`),
  ];
}
