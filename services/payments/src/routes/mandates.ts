import type { FastifyInstance } from "fastify";
import { RAIL_CAP_PAISE } from "../config.js";
import type { AppContext } from "../context.js";
import { AppError } from "../errors.js";

export function registerMandates(app: FastifyInstance, ctx: AppContext): void {
  app.post("/mandates", {
    schema: { body: {
      type: "object", additionalProperties: false, required: ["approval_id", "consent_id", "amount_paise"],
      properties: { approval_id: { type: "string", minLength: 1 }, consent_id: { type: "string", minLength: 1 }, amount_paise: { type: "integer", minimum: 1 } },
    } },
  }, async (req, reply) => {
    const b = req.body as { approval_id: string; consent_id: string; amount_paise: number };
    if (b.amount_paise > RAIL_CAP_PAISE) {
      throw new AppError(422, "AMOUNT_EXCEEDS_RAIL_CAP", "amount exceeds the rail cap", { cap_paise: RAIL_CAP_PAISE });
    }
    const consent = await ctx.consents.get(b.consent_id);
    if (consent.approval_id !== b.approval_id) throw new AppError(409, "CONSENT_APPROVAL_MISMATCH", "consent belongs to another approval");
    if (consent.status !== "granted") throw new AppError(409, "CONSENT_NOT_GRANTED", `consent is ${consent.status}`);
    if (b.amount_paise > consent.max_txn_paise) throw new AppError(422, "AMOUNT_EXCEEDS_CONSENT", "amount exceeds the consented maximum");
    const m = await ctx.mandates.create({ approval_id: b.approval_id, consent, amount_paise: b.amount_paise });
    return reply.status(201).send(m);
  });

  app.get("/mandates/:id", async (req) => ctx.mandates.get((req.params as { id: string }).id));
}
