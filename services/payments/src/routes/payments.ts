import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context.js";

export function registerPayments(app: FastifyInstance, ctx: AppContext): void {
  app.post("/payments/execute", {
    schema: { body: {
      type: "object", additionalProperties: false,
      required: ["approval_id", "gate_token", "quote_ref", "pay_url", "amount_paise", "terms_hash", "idempotency_key"],
      properties: {
        approval_id: { type: "string", minLength: 1 }, gate_token: { type: "string", minLength: 1 }, quote_ref: { type: "string", minLength: 1 },
        pay_url: { type: "string", minLength: 1 }, amount_paise: { type: "integer", minimum: 1 },
        terms_hash: { type: "string", minLength: 1 }, idempotency_key: { type: "string", minLength: 1, maxLength: 128 },
      },
    } },
  }, async (req, reply) => {
    const { status, receipt } = await ctx.payments.execute(req.body as never);
    return reply.status(status).send(receipt);
  });

  app.get("/payments/:payment_id", async (req, reply) => {
    const { status, receipt } = await ctx.payments.get((req.params as { payment_id: string }).payment_id);
    return reply.status(status).send(receipt);
  });
}
