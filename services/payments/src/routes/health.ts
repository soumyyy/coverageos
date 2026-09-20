import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context.js";

export function registerHealth(app: FastifyInstance, ctx: AppContext): void {
  app.get("/health", async () => ({ ok: true, mode: ctx.config.mode, pine_reachable: await ctx.pineReachable() }));
}
