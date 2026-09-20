import type { SimContext } from "./context.js";
import { SimError } from "./errors.js";
import type { IssuanceRecord } from "./types.js";

export function addYearMinusDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y + 1, m - 1, d - 1)).toISOString().slice(0, 10);
}

export function issuanceBody(r: IssuanceRecord) {
  return { issuance: r.issuance, payment_ref: r.payment_ref, issued_at: r.issued_at, source_type: "simulated_insurer" };
}

/** The one place a policy is issued. Called by POST /issue and by the P3P pay route. */
export function issueFor(ctx: SimContext, quoteRef: string, paymentRef: string, presentedHash: string): { record: IssuanceRecord; replay: boolean } {
  const quote = ctx.store.getQuote(quoteRef);
  if (!quote) throw new SimError(404, "QUOTE_NOT_FOUND", `no quote ${quoteRef}`, { quote_ref: quoteRef });
  const current = quote.final_terms.terms_hash;
  if (presentedHash !== current) {
    throw new SimError(409, "TERMS_HASH_MISMATCH", "terms hash is not the hash of the stored quote", { presented: presentedHash, current });
  }
  const existing = ctx.store.getIssuance(quoteRef);
  if (existing) {
    if (existing.payment_ref === paymentRef) return { record: existing, replay: true };
    throw new SimError(409, "ALREADY_ISSUED", "a policy was already issued for this quote", { quote_ref: quoteRef });
  }
  const t = quote.final_terms.terms;
  const record: IssuanceRecord = {
    quote_ref: quoteRef,
    payment_ref: paymentRef,
    terms_hash: current,
    issued_at: ctx.config.now().toISOString(),
    issuance: {
      simulated_policy_ref: `SIM-${quoteRef.replace(/^qr_/, "")}`,
      period_start: t.period_start,
      period_end: addYearMinusDay(t.period_start),
      product_id: t.product_id,
      uin: t.uin,
      sum_insured_paise: t.sum_insured_paise,
      premium_paise: t.premium_paise,
    },
  };
  ctx.store.putIssuance(record);
  return { record, replay: false };
}
