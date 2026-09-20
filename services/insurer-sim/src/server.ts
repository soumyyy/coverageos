import Fastify, { type FastifyInstance } from "fastify";
import { loadConfig, type SimConfig } from "./config.js";
import { createContext, type ServerDeps } from "./context.js";
import { SimError, errorBody } from "./errors.js";
import { registerHealth } from "./routes/health.js";
import { registerIssuanceRoutes } from "./routes/issuance.js";
import { registerPayRoute } from "./routes/pay.js";
import { registerQuoteRoutes } from "./routes/quotes.js";
import { registerScenarioRoutes } from "./routes/scenario.js";

export function buildServer(overrides: Partial<SimConfig> = {}, deps: ServerDeps = {}): FastifyInstance {
  return buildServerFromConfig(loadConfig(process.env, overrides), deps);
}

export function buildServerFromConfig(config: SimConfig, deps: ServerDeps = {}): FastifyInstance {
  const ctx = createContext(config, deps);
  const app = Fastify({ logger: false });

  // Every response, errors included, labels itself simulated.
  app.addHook("onRequest", async (_req, reply) => {
    reply.header("x-coverageos-source", "simulated_insurer");
  });

  // JSON parser that accepts an empty body (the P3P client POSTs the pay route without one).
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    if (body === "") return done(null, {});
    try {
      done(null, JSON.parse(body as string));
    } catch {
      done(new SimError(400, "INVALID_JSON", "request body is not valid JSON"), undefined);
    }
  });

  app.setNotFoundHandler((req, reply) =>
    reply.status(404).send(errorBody("NOT_FOUND", `route ${req.method} ${req.url.split("?")[0]} not found`)));
  app.setErrorHandler((err: Error, _req, reply) => {
    if (err instanceof SimError) return reply.status(err.status).send(errorBody(err.code, err.message, err.details));
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 400 && status < 500) return reply.status(status).send(errorBody("BAD_REQUEST", err.message));
    return reply.status(500).send(errorBody("INTERNAL", "internal error"));
  });

  registerHealth(app, ctx);
  registerScenarioRoutes(app, ctx);
  registerQuoteRoutes(app, ctx);
  registerIssuanceRoutes(app, ctx);
  registerPayRoute(app, ctx);
  // Routes added by later tasks are registered below, in order.

  return app;
}
