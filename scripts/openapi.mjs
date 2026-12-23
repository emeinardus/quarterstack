// SPDX-License-Identifier: AGPL-3.0-only
// Derives the API contract (OpenAPI 3.1) from the controllers: paths from their decorators, request bodies from
// the zod schemas they parse with, answers from their return types. Run `node scripts/openapi.mjs` after changing the API.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const api = join(root, "apps/api");
const modules = join(api, "src/modules");
const VERBS = { Get: "get", Post: "post", Put: "put", Patch: "patch", Delete: "delete" };

function program() {
  const file = ts.readConfigFile(join(api, "tsconfig.json"), ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(file.config, ts.sys, api);
  return ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true });
}

function schemaOf(checker, type, at, seen = new Set()) {
  const F = ts.TypeFlags;
  if (type.flags & (F.Any | F.Unknown)) return {};
  if (type.flags & F.StringLiteral) return { type: "string", enum: [type.value] };
  if (type.flags & F.NumberLiteral) return { type: "number", enum: [type.value] };
  if (type.flags & F.BooleanLiteral) return { type: "boolean", enum: [checker.typeToString(type) === "true"] };
  if (type.flags & (F.String | F.TemplateLiteral)) return { type: "string" };
  if (type.flags & F.Number) return { type: "number" };
  if (type.flags & F.Boolean) return { type: "boolean" };
  if (type.flags & F.Null) return { type: "null" };
  if (type.isUnion()) return union(type.types.filter((t) => !(t.flags & (F.Undefined | F.Void))).map((t) => schemaOf(checker, t, at, seen)));
  // Branded ids are `string & {…}`.
  if (type.isIntersection()) {
    const primitive = type.types.find((t) => t.flags & (F.String | F.Number));
    if (primitive) return schemaOf(checker, primitive, at, seen);
  }
  const name = type.getSymbol()?.getName();
  if (name === "Date") return { type: "string", format: "date-time" };
  if (name === "Uint8Array" || name === "Buffer") return {};
  if (seen.has(type)) return {};
  const next = new Set(seen).add(type);
  if (checker.isTupleType(type)) return { type: "array" };
  if (checker.isArrayType(type)) return { type: "array", items: schemaOf(checker, checker.getTypeArguments(type)[0], at, next) };
  const properties = {};
  const required = [];
  for (const p of checker.getPropertiesOfType(type)) {
    const t = checker.getTypeOfSymbolAtLocation(p, at);
    if (t.getCallSignatures().length) continue;
    properties[p.getName()] = schemaOf(checker, t, at, next);
    const optional = p.flags & ts.SymbolFlags.Optional || (t.isUnion() && t.types.some((u) => u.flags & F.Undefined)) || t.flags & F.Undefined;
    if (!optional) required.push(p.getName());
  }
  const out = { type: "object", properties };
  if (required.length) out.required = required.sort();
  const index = type.getStringIndexType();
  if (index) out.additionalProperties = schemaOf(checker, index, at, next);
  return out;
}

function union(parts) {
  const unique = [...new Map(parts.map((p) => [JSON.stringify(p), p])).values()];
  const literals = unique.filter((p) => p.enum);
  const rest = unique.filter((p) => !p.enum);
  for (const kind of new Set(literals.map((l) => l.type))) {
    const values = literals.filter((l) => l.type === kind).flatMap((l) => l.enum);
    if (rest.some((r) => r.type === kind && Object.keys(r).length === 1)) continue;
    rest.push(kind === "boolean" && values.includes(true) && values.includes(false) ? { type: "boolean" } : { type: kind, enum: values });
  }
  if (rest.some((r) => Object.keys(r).length === 0)) return {};
  return rest.length === 1 ? rest[0] : { anyOf: rest };
}

const decorators = (node) => (ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : []).map((d) => (ts.isCallExpression(d.expression) ? { name: d.expression.expression.getText(), args: d.expression.arguments } : { name: d.expression.getText(), args: [] }));
const literal = (arg) => (arg && ts.isStringLiteralLike(arg) ? arg.text : "");

function parsedSchema(checker, method) {
  let found = null;
  const walk = (node) => {
    if (found) return;
    if (ts.isCallExpression(node) && node.expression.getText() === "parse" && node.arguments[0]) {
      const zod = checker.getTypeAtLocation(node.arguments[0]);
      const input = zod.getProperty("_input");
      if (input) found = schemaOf(checker, checker.getTypeOfSymbolAtLocation(input, node), node);
    }
    ts.forEachChild(node, walk);
  };
  walk(method);
  return found;
}

export function buildContract() {
  const p = program();
  const checker = p.getTypeChecker();
  const paths = {};
  const http = join(api, "src/http");
  const files = [modules, http].flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith(".controller.ts")).map((f) => join(dir, f)));
  for (const file of files.sort()) {
    const source = p.getSourceFile(file);
    for (const cls of source.statements.filter(ts.isClassDeclaration)) {
      const controller = decorators(cls).find((d) => d.name === "Controller");
      if (!controller) continue;
      const classPublic = decorators(cls).some((d) => d.name === "Public");
      for (const method of cls.members.filter(ts.isMethodDeclaration)) {
        const marks = decorators(method);
        for (const route of marks.filter((d) => d.name in VERBS)) {
          const verb = VERBS[route.name];
          const path = "/" + [literal(controller.args[0]), literal(route.args[0])].join("/").split("/").filter(Boolean).join("/").replace(/:(\w+)/g, "{$1}");
          const parameters = [...path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
          let manual = false;
          for (const param of method.parameters) {
            for (const d of decorators(param)) {
              if (d.name === "Query" && literal(d.args[0])) parameters.push({ name: literal(d.args[0]), in: "query", required: false, schema: { type: "string" } });
              if (d.name === "Res") manual = !d.args[0]?.getText().includes("passthrough");
            }
          }
          const operation = { operationId: `${cls.name.text.replace(/Controller$/, "")}_${method.name.getText()}` };
          if (classPublic || marks.some((d) => d.name === "Public")) operation.security = [];
          if (parameters.length) operation.parameters = parameters;
          const body = parsedSchema(checker, method);
          if (body) operation.requestBody = { content: { "application/json": { schema: body } } };
          const code = marks.find((d) => d.name === "HttpCode")?.args[0]?.getText() ?? (verb === "post" ? "201" : "200");
          const answer = checker.getAwaitedType(checker.getReturnTypeOfSignature(checker.getSignatureFromDeclaration(method)));
          const empty = code === "204" || answer.flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined);
          operation.responses = manual
            ? { default: { description: "Redirect, file or other answer that is not described here." } }
            : { [code]: empty ? { description: "No content." } : { description: "Success.", content: { "application/json": { schema: schemaOf(checker, answer, method) } } }, default: { $ref: "#/components/responses/Problem" } };
          (paths[path] ??= {})[verb] = operation;
        }
      }
    }
  }
  const version = /SOURCE_VERSION = "([^"]+)"/.exec(readFileSync(join(api, "../../packages/config/src/version.ts"), "utf8"))[1];
  const text = { type: "string" };
  return {
    openapi: "3.1.0",
    info: { title: "Quarterstack API", version, license: { name: "AGPL-3.0-only", identifier: "AGPL-3.0-only" }, description: "Generated by scripts/openapi.mjs. Changing requests need the X-CSRF-Token header. Backends may return additional fields." },
    security: [{ session: [] }, { token: [] }],
    paths: Object.fromEntries(Object.keys(paths).sort().map((k) => [k, paths[k]])),
    components: {
      securitySchemes: { session: { type: "apiKey", in: "cookie", name: "qs_session" }, token: { type: "http", scheme: "bearer" } },
      responses: {
        Problem: {
          description: "Error (RFC 9457).",
          content: { "application/problem+json": { schema: { type: "object", properties: { type: text, title: text, status: { type: "number" }, detail: text, errors: { type: "array", items: { type: "object", properties: { field: text, message: text }, required: ["field", "message"] } } }, required: ["status", "title"] } } },
        },
      },
    },
  };
}

// The compiler's order of union members depends on what it looked at first, so sort everything that is a set.
function canonical(value, key) {
  if (Array.isArray(value)) {
    const items = value.map((v) => canonical(v));
    return ["enum", "required", "anyOf"].includes(key) ? items.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)) : items;
  }
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k], k)]));
}

export function contractFiles() {
  const json = JSON.stringify(canonical(buildContract()), null, 1) + "\n";
  return {
    [join(root, "contract/openapi.json")]: json,
    [join(root, "apps/cli/src/conformance/contract.generated.ts")]: `// SPDX-License-Identifier: AGPL-3.0-only\n// Generated by scripts/openapi.mjs. Do not edit.\nexport const CONTRACT_JSON = ${JSON.stringify(JSON.stringify(JSON.parse(json)))};\n`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [path, content] of Object.entries(contractFiles())) writeFileSync(path, content);
  console.log("contract written");
}
