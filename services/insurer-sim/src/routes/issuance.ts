import type { FastifyInstance } from "fastify";
import type { SimContext } from "../context.js";
import { SimError } from "../errors.js";
import { issuanceBody, issueFor } from "../issuance.js";
import { bad, isObj, str } from "../validate.js";

export function registerIssuanceRoutes(app: FastifyInstance, ctx: SimContext): void {
  app.post<{ Params: { quote_ref: string } }>("/v1/quotes/:quote_ref/issue", async (req) => {
    if (!isObj(req.body)) throw bad("body", "must be a JSON object");
    const termsHash = str(req.body.terms_hash, "terms_hash");
    const paymentRef = str(req.body.payment_ref, "payment_ref");
    return issuanceBody(issueFor(ctx, req.params.quote_ref, paymentRef, termsHash).record);
  });

  app.get<{ Params: { quote_ref: string } }>("/v1/quotes/:quote_ref/issuance", async (req) => {
    const rec = ctx.store.getIssuance(req.params.quote_ref);
    if (!rec) throw new SimError(404, "ISSUANCE_NOT_FOUND", "no issuance for this quote", { quote_ref: req.params.quote_ref });
    return issuanceBody(rec);
  });
}
