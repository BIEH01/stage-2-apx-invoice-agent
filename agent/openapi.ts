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
}

export interface Catalog {
  title: string;
  version: string;
  operations: Operation[];
}

const METHODS = ["get", "post", "put", "delete"] as const;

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
