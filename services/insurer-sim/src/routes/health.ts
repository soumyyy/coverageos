import type { FastifyInstance } from "fastify";
import type { SimContext } from "../context.js";

export function registerHealth(app: FastifyInstance, ctx: SimContext): void {
  app.get("/health", async () => ({
    ok: true,
    scenario: ctx.scenarioState.scenario,
    merchant_mode: ctx.config.merchantMode,
    corpus: ctx.corpus.source,
    source_type: "simulated_insurer",
  }));
}
