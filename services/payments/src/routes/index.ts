import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context.js";
import { registerConsents } from "./consents.js";
import { registerMandates } from "./mandates.js";
import { registerPayments } from "./payments.js";
import { registerWebhooks } from "./webhooks.js";
import { registerHealth } from "./health.js";

export function registerRoutes(app: FastifyInstance, ctx: AppContext): void {
  registerHealth(app, ctx);
  registerConsents(app, ctx);
  registerMandates(app, ctx);
  registerPayments(app, ctx);
  registerWebhooks(app, ctx);
}
