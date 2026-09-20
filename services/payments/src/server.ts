import Fastify, { type FastifyInstance } from "fastify";
import { createContext, type ContextOverrides } from "./context.js";
import { installErrorHandler } from "./errors.js";
import { registerRoutes } from "./routes/index.js";

export function buildServer(over: ContextOverrides = {}): FastifyInstance {
  const ctx = createContext(over);
  const app = Fastify({ logger: false });
  installErrorHandler(app);
  registerRoutes(app, ctx);
  return app;
}
