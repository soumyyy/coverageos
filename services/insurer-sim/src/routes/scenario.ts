import type { FastifyInstance } from "fastify";
import type { SimContext } from "../context.js";
import { parseScenarioBody } from "../validate.js";

/** Registered only when DEMO_MODE=1; otherwise the route does not exist and the server answers 404. */
export function registerScenarioRoutes(app: FastifyInstance, ctx: SimContext): void {
  if (!ctx.config.demoMode) return;
  const view = () => ({ ...ctx.scenarioState, source_type: "simulated_insurer" });
  app.get("/v1/_scenario", async () => view());
  app.put("/v1/_scenario", async (req) => {
    ctx.scenarioState = parseScenarioBody(req.body);
    return view();
  });
}
