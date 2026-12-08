import { randomUUID } from "node:crypto";
import Fastify, { type FastifyBaseLogger, type FastifyError, type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { AppError, type Core } from "@opencall/core";
import type { ApiConfig } from "./config";
import { clientIp, type AppContext } from "./http";
import { openApiDocument } from "./openapi";
import { createStore } from "./storage";
import { authRoutes } from "./routes/auth";
import { campaignRoutes } from "./routes/campaigns";
import { engagementRoutes } from "./routes/engagement";
import { faucetRoutes } from "./routes/faucet";
import { insightRoutes } from "./routes/insights";
import { requestRoutes } from "./routes/requests";
import { resolutionRoutes } from "./routes/resolution";
import { healthRoutes, systemRoutes } from "./routes/system";
import { tradingRoutes } from "./routes/trading";
import { workspaceRoutes } from "./routes/workspaces";

export async function buildApp(core: Core, config: ApiConfig): Promise<FastifyInstance> {
  const app = Fastify({
    loggerInstance: core.log as FastifyBaseLogger,
    genReqId: () => randomUUID(),
    bodyLimit: 64 * 1024,
    // Trust only the configured number of proxy hops for client addresses.
    trustProxy: (_address, hop) => hop < config.env.TRUST_PROXY_HOPS,
    disableRequestLogging: config.env.NODE_ENV === "test",
  });
  const ctx: AppContext = { core, config };
  const store = createStore(core, config);

  await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } });
  await app.register(cookie);
  await app.register(rateLimit, {
    // The web server caches its reads, so its shared allowance only needs headroom for page bursts.
    max: (_req, key) => (key === "web-server" ? 3000 : 300),
    timeWindow: "1 minute",
    keyGenerator: (req) => clientIp(config, req),
    errorResponseBuilder: (_req, context) =>
      new AppError(429, "rate_limited", `Too many requests. Try again in ${context.after}.`, undefined, true),
  });
  app.addContentTypeParser("application/octet-stream", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  for (const type of ["image/png", "image/jpeg", "image/webp"]) {
    app.addContentTypeParser(type, { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  }

  app.addHook("onSend", async (req, reply) => {
    reply.header("x-request-id", req.id);
    if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
  });

  app.setErrorHandler((error: FastifyError | AppError, req, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.status).send({
        error: { code: error.code, message: error.message, retryable: error.retryable, requestId: req.id, details: error.details },
      });
    }
    const status = (error as FastifyError).statusCode ?? 500;
    if (status >= 500) req.log.error({ err: error }, "request failed");
    return reply.code(status).send({
      error: {
        code: status >= 500 ? "internal" : "bad_request",
        // Internal details stay in the logs.
        message: status >= 500 ? "Something went wrong. Try again shortly." : "The request could not be read.",
        retryable: status >= 500,
        requestId: req.id,
      },
    });
  });
  app.setNotFoundHandler((req, reply) =>
    reply.code(404).send({ error: { code: "not_found", message: "This page could not be found.", retryable: false, requestId: req.id } }),
  );

  // Every route the API registers, for the generated OpenAPI document.
  const routes: { method: string; url: string }[] = [];
  app.addHook("onRoute", (route) => {
    for (const method of [route.method].flat()) {
      if (method !== "HEAD" && method !== "OPTIONS") routes.push({ method, url: route.url });
    }
  });
  app.get("/api/v1/openapi.json", async () => openApiDocument(routes, core.releaseSha));

  healthRoutes(app, ctx);
  await app.register(
    async (scoped) => {
      systemRoutes(scoped, ctx);
      authRoutes(scoped, ctx);
      workspaceRoutes(scoped, ctx);
      requestRoutes(scoped, ctx);
      campaignRoutes(scoped, ctx);
      tradingRoutes(scoped, ctx);
      resolutionRoutes(scoped, ctx);
      insightRoutes(scoped, ctx);
      engagementRoutes(scoped, ctx, store);
      faucetRoutes(scoped, ctx);
    },
    { prefix: "/api/v1/:network" },
  );
  return app;
}
