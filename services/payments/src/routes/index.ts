import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context.js";
import { registerHealth } from "./health.js";

export function registerRoutes(app: FastifyInstance, ctx: AppContext): void {
  registerHealth(app, ctx);
}
