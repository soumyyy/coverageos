import type { FastifyInstance } from "fastify";
import type { SimContext } from "../context.js";
import { SimError } from "../errors.js";
import { issuanceBody, issueFor } from "../issuance.js";

const header = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

export function registerPayRoute(app: FastifyInstance, ctx: SimContext): void {
  app.post<{ Params: { quote_ref: string } }>("/v1/quotes/:quote_ref/pay", async (req, reply) => {
    const ref = req.params.quote_ref;
    const quote = ctx.store.getQuote(ref);
    if (!quote) throw new SimError(404, "QUOTE_NOT_FOUND", `no quote ${ref}`, { quote_ref: ref });

    // 1. Terms check comes first: on mismatch there is no 402 and the payment rail is never touched.
    const current = quote.final_terms.terms_hash;
    const presented = header(req.headers["x-coverageos-terms-hash"]);
    if (presented !== current) {
      throw new SimError(409, "TERMS_HASH_MISMATCH", "X-CoverageOS-Terms-Hash is not the hash of the stored quote",
        { presented: presented ?? null, current });
    }
    // 2. Never start a second payment for an issued quote.
    if (ctx.store.getIssuance(ref)) throw new SimError(409, "ALREADY_ISSUED", "a policy was already issued for this quote", { quote_ref: ref });
    if (!ctx.merchant) {
      throw new SimError(501, "MERCHANT_MODE_NO_P3P", `merchant_mode ${ctx.config.merchantMode} has no P3P pay route; use POST /issue`, { merchant_mode: ctx.config.merchantMode });
    }

    const outcome = await ctx.merchant.decide(
      { quote_ref: ref, premium_paise: quote.final_terms.terms.premium_paise, terms_hash: current },
      { credential: header(req.headers["p3p-credential"]), grantexToken: header(req.headers["x-grantex-token"]) },
    );
    if (outcome.kind === "respond") return reply.status(outcome.status).headers(outcome.headers).send(outcome.body);

    const { record } = issueFor(ctx, ref, outcome.paymentRef, current);
    return reply.status(200).header("payment-receipt", outcome.receiptHeader).send(issuanceBody(record));
  });
}
