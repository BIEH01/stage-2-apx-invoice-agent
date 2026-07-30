import { readFileSync } from "node:fs";
import { parse } from "yaml";

/**
 * A compact, machine-extracted description of one operation in the contract.
 *
 * We parse this ourselves rather than asking the LLM to read the raw YAML.
 * The catalog is the *ground truth* the model is allowed to reference, and the
 * set of documented status codes here is what post-generation validation
 * checks generated cases against. If it is not in the catalog, it did not come
 * from the contract.
 */
export interface Operation {
  operationId: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  /** Templated path exactly as it appears in the spec, e.g. /users/v1/{username} */
  path: string;
  tag: string;
  summary: string;
  /** true if the operation declares `security: [{ bearerAuth: [] }]` */
  requiresAuth: boolean;
  /** Status codes the contract documents for this operation, e.g. [200, 400, 401] */
  documentedStatuses: number[];
  /** Names of path parameters, e.g. ["username"] */
  pathParams: string[];
  /** Top-level property names of the request body, if any, e.g. ["username","password"] */
  requestBodyProps: string[];
  hasRequestBody: boolean;
  /**
   * The contract's JSON schema for each documented status, with `$ref`s
   * resolved, keyed by status code. Statuses that document no JSON body (a
   * bare 204, or `content: {}`) are absent.
   *
   * This is what lets the renderer assert response *shape* against the
   * contract rather than leaving it to whatever the model happened to think of.
   */
  responseSchemas: Record<number, unknown>;
}

export interface Catalog {
  title: string;
  version: string;
  operations: Operation[];
}

const METHODS = ["get", "post", "put", "delete"] as const;

/**
 * Inlines `$ref` pointers so the emitted schema stands alone.
 *
 * This contract only uses local component refs (`#/components/schemas/Error`),
 * which is all that is handled: anything else is left as-is rather than
 * guessed at. `seen` breaks cycles — a self-referential schema would otherwise
 * recurse forever.
 */
function resolveRefs(node: unknown, doc: any, seen = new Set<string>()): unknown {
  if (Array.isArray(node)) return node.map((n) => resolveRefs(n, doc, seen));
  if (!node || typeof node !== "object") return node;

  const obj = node as Record<string, unknown>;
  const ref = obj.$ref;
  if (typeof ref === "string") {
    if (!ref.startsWith("#/") || seen.has(ref)) return {};
    const target = ref
      .slice(2)
      .split("/")
      .reduce<any>((acc, key) => acc?.[key], doc);
    if (target === undefined) return {};
    return resolveRefs(target, doc, new Set([...seen, ref]));
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    out[key] = resolveRefs(value, doc, seen);
  }
  return out;
}

export function loadCatalog(specPath: string): Catalog {
  const doc = parse(readFileSync(specPath, "utf8"));
  const operations: Operation[] = [];

  for (const [path, pathItem] of Object.entries<any>(doc.paths ?? {})) {
    for (const method of METHODS) {
      const op = pathItem?.[method];
      if (!op) continue;

      const documentedStatuses = Object.keys(op.responses ?? {})
        .map((s) => Number.parseInt(s, 10))
        .filter((n) => !Number.isNaN(n))
        .sort((a, b) => a - b);

      const responseSchemas: Record<number, unknown> = {};
      for (const [statusKey, response] of Object.entries<any>(
        op.responses ?? {},
      )) {
        const status = Number.parseInt(statusKey, 10);
        if (Number.isNaN(status)) continue;
        const schema = response?.content?.["application/json"]?.schema;
        if (schema) responseSchemas[status] = resolveRefs(schema, doc);
      }

      const requiresAuth = Array.isArray(op.security)
        ? op.security.some((s: Record<string, unknown>) => "bearerAuth" in s)
        : false;

      const pathParams = (op.parameters ?? [])
        .filter((p: any) => p?.in === "path")
        .map((p: any) => p.name as string);

      const bodySchema =
        op.requestBody?.content?.["application/json"]?.schema ?? null;
      const requestBodyProps = bodySchema?.properties
        ? Object.keys(bodySchema.properties)
        : [];

      operations.push({
        operationId: op.operationId ?? `${method}:${path}`,
        method: method.toUpperCase() as Operation["method"],
        path,
        tag: (op.tags?.[0] as string) ?? "default",
        summary: op.summary ?? "",
        requiresAuth,
        documentedStatuses,
        pathParams,
        requestBodyProps,
        hasRequestBody: Boolean(op.requestBody),
        responseSchemas,
      });
    }
  }

  return {
    title: doc.info?.title ?? "unknown",
    version: doc.info?.version ?? "unknown",
    operations,
  };
}

/** A stable string key for an operation: "GET /users/v1/{username}". */
export function opKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${path}`;
}
