import { randomBytes } from "node:crypto";
import { termsHash } from "@coverageos/contracts";
import type { SimContext } from "./context.js";
import { findQuote } from "./corpus.js";
import { SimError } from "./errors.js";
import { applyScenario } from "./scenarios.js";
import { buildComparableTerms } from "./terms.js";
import type { QuoteRequest, StoredQuote } from "./types.js";

export function newIds(): { proposal_id: string; quote_ref: string } {
  const hex = randomBytes(6).toString("hex").toUpperCase();
  return { proposal_id: `prop_${hex}`, quote_ref: `qr_${hex}` };
}

export class QuoteService {
  constructor(private readonly ctx: SimContext) {}

  /** Rebuild final terms from the corpus and quotes, apply the scenario in force, optionally store under quote_ref. */
  build(req: QuoteRequest, quoteRef: string, persist: boolean): StoredQuote {
    const { corpus, config, scenarioState, store } = this.ctx;
    const product = corpus.products.get(req.product_id);
    if (!product) throw new SimError(404, "PRODUCT_NOT_FOUND", `no product ${req.product_id}`, { product_id: req.product_id });
    const quote = findQuote(corpus, req.product_id, req.persona_id, req.sum_insured_paise);
    if (!quote) {
      throw new SimError(404, "QUOTE_NOT_FOUND", "no captured quote for this product, persona and sum insured",
        { product_id: req.product_id, persona_id: req.persona_id, sum_insured_paise: req.sum_insured_paise });
    }
    // Product-derived fields come from the corpus and the quote; only the continuity half comes from the caller's context.
    const base = buildComparableTerms({ action: req.action, product, quote, period_start: req.period_start, continuity: req.continuity });
    const r = applyScenario({ scenario: scenarioState.scenario, action: req.action, terms: base, product, overrides: scenarioState.overrides });
    const stored: StoredQuote = {
      quote_ref: quoteRef,
      request: req,
      scenario: r.applied,
      scenario_note: r.note,
      final_terms: {
        quote_ref: quoteRef,
        terms: r.terms,
        terms_hash: termsHash(r.terms),
        underwriting_note: r.underwriting_note,
        pay_url: `${config.publicBaseUrl}/v1/quotes/${quoteRef}/pay`,
        source_type: "simulated_insurer",
        fetched_at: config.now().toISOString(),
      },
    };
    if (persist) store.putQuote(stored);
    return stored;
  }

  /** Applies the scenario in force now. Once issued, the quote is frozen and returned as stored. */
  finalTermsForProposal(id: string): StoredQuote {
    const p = this.ctx.store.getProposal(id);
    if (!p) throw new SimError(404, "PROPOSAL_NOT_FOUND", `no proposal ${id}`, { proposal_id: id });
    const frozen = this.ctx.store.getIssuance(p.quote_ref) ? this.ctx.store.getQuote(p.quote_ref) : undefined;
    return frozen ?? this.build(p.request, p.quote_ref, true);
  }
}
