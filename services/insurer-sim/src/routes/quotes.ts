import type { FastifyInstance, FastifyReply } from "fastify";
import type { SimContext } from "../context.js";
import { QuoteService, newIds } from "../quotes.js";
import type { StoredQuote } from "../types.js";
import { parseQuoteRequest } from "../validate.js";

function sendFinalTerms(reply: FastifyReply, ctx: SimContext, s: StoredQuote) {
  reply.header("x-sim-scenario", s.scenario);
  reply.header("x-sim-scenario-requested", ctx.scenarioState.scenario);
  if (s.scenario_note) reply.header("x-sim-scenario-note", s.scenario_note);
  return reply.send(s.final_terms);
}

export function registerQuoteRoutes(app: FastifyInstance, ctx: SimContext): void {
  const svc = new QuoteService(ctx);

  app.post("/v1/renewal-quotes", async (req, reply) => {
    const parsed = parseQuoteRequest(req.body, "renewal");
    const ids = newIds();
    return sendFinalTerms(reply, ctx, svc.build(parsed, ids.quote_ref, true));
  });

  app.post("/v1/proposals", async (req) => {
    const parsed = parseQuoteRequest(req.body, "proposal");
    const ids = newIds();
    svc.build(parsed, ids.quote_ref, false); // fail early on unknown product or quote
    ctx.store.putProposal({ proposal_id: ids.proposal_id, quote_ref: ids.quote_ref, request: parsed });
    return { proposal_id: ids.proposal_id, source_type: "simulated_insurer" };
  });

  app.get<{ Params: { id: string } }>("/v1/proposals/:id/final-terms", async (req, reply) =>
    sendFinalTerms(reply, ctx, svc.finalTermsForProposal(req.params.id)));
}
