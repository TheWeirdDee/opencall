// OpenAPI 3.1 document built from the routes Fastify actually registered, so it cannot drift from
// the code. Handlers validate bodies and queries with Zod; this document describes paths, path
// parameters, the network namespace and the shared response envelopes.
export function openApiDocument(routes: { method: string; url: string }[], release: string | null) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const { method, url } of routes) {
    if (url === "/api/v1/openapi.json" || url === "*") continue;
    const path = url.replace(/:(\w+)/g, "{$1}");
    const params = [...url.matchAll(/:(\w+)/g)].map(([, name]) => ({
      name,
      in: "path",
      required: true,
      schema: name === "network" ? { type: "string", enum: ["devnet", "mainnet"] } : { type: "string" },
    }));
    const unsafe = !["GET", "HEAD"].includes(method);
    paths[path] ??= {};
    paths[path][method.toLowerCase()] = {
      operationId: `${method.toLowerCase()} ${path}`,
      parameters: [
        ...params,
        ...(unsafe && url.includes("/operations/prepare")
          ? [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", format: "uuid" } }]
          : []),
      ],
      ...(unsafe ? { security: [{ session: [], csrf: [] }] } : {}),
      responses: {
        "200": { description: "Success", content: { "application/json": { schema: { $ref: "#/components/schemas/Success" } } } },
        default: { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "OpenCall API",
      version: release ?? "development",
      description:
        "Community prediction-market commissioning on Solana. Financial routes prepare unsigned transactions; wallets sign them. Request bodies are validated server-side; see packages/shared/src/schemas.ts.",
    },
    servers: [{ url: "/" }],
    paths,
    components: {
      securitySchemes: {
        session: { type: "apiKey", in: "cookie", name: "oc_session_{network}" },
        csrf: { type: "apiKey", in: "header", name: "x-csrf-token" },
      },
      schemas: {
        Success: {
          type: "object",
          required: ["data", "meta"],
          properties: {
            data: {},
            meta: {
              type: "object",
              properties: {
                requestId: { type: "string" },
                network: { type: "string" },
                asOf: { type: "string", format: "date-time" },
                nextCursor: { type: ["string", "null"] },
              },
            },
          },
        },
        Error: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              type: "object",
              required: ["code", "message", "retryable", "requestId"],
              properties: {
                code: { type: "string" },
                message: { type: "string" },
                retryable: { type: "boolean" },
                requestId: { type: "string" },
                details: {},
              },
            },
          },
        },
      },
    },
  };
}
