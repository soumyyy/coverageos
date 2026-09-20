import type { Config } from "../config.js";
import type { PineHttp } from "../pine-http.js";
import type { InsurerClient } from "../insurer.js";
import type { PaymentRow, Store } from "../store.js";
import type { PayRail, RailResult } from "./types.js";

const errorCode = (body: any): string | null => {
  const c = body?.code ?? body?.error?.code ?? body?.error_detail?.code;
  return typeof c === "string" ? c : null;
};

/** An `issuing` claim older than this is treated as abandoned by a crashed process and may be reclaimed. */
const ISSUE_LEASE_MS = 30_000;

export class CheckoutPayRail implements PayRail {
  readonly needsMandate = false;
  readonly pollOnExecute = false;
  readonly resumable = true;
  constructor(private d: { config: Config; pine: PineHttp; insurer: InsurerClient; store: Store; now: () => number; issueLeaseMs?: number }) {}

  async ping(): Promise<boolean> {
    try { await this.d.pine.token(); return true; } catch { return false; }
  }

  async execute({ payment }: { payment: PaymentRow }): Promise<RailResult> {
    const r = await this.d.pine.request("POST", "/api/checkout/v1/orders", {
      merchant_order_reference: payment.payment_id,
      order_amount: { value: payment.amount_paise, currency: "INR" },
      integration_mode: "REDIRECT",
      pre_auth: false, // card pre-auth is disabled on the test merchant; plain checkout is the proven path
      allowed_payment_methods: ["CARD"],
      callback_url: this.d.config.pine.checkoutReturnUrl,
      merchant_metadata: { quote_ref: payment.quote_ref, terms_hash: payment.terms_hash },
    });
    const data = r.body?.data ?? r.body;
    if (r.status >= 200 && r.status < 300 && typeof data?.order_id === "string" && typeof data?.redirect_url === "string") {
      return { status: "pending", pine_order_id: data.order_id, checkout_url: data.redirect_url };
    }
    return { status: "failed", failure_code: errorCode(r.body) ?? `PINE_ORDER_CREATE_${r.status}` };
  }

  /** Reads the Pine order. PROCESSED handling (issue the policy once) is added in S07.6b. */
  async refresh(p: PaymentRow): Promise<RailResult | null> {
    if (!p.pine_order_id) return null;
    try {
      const r = await this.d.pine.request("GET", `/api/pay/v1/orders/${encodeURIComponent(p.pine_order_id)}`);
      if (r.status < 200 || r.status >= 300) return null;
      const order = r.body?.data ?? r.body;
      const status = String(order?.status ?? "").toUpperCase();
      if (status === "FAILED" || status === "CANCELLED") {
        const detail = order?.error_detail ?? order?.payments?.at?.(-1)?.error_detail;
        return { status: "failed", failure_code: errorCode({ error_detail: detail }) ?? `PINE_ORDER_${status}` };
      }
      if (status === "PROCESSED") return this.finalise(p);
      return { status: "pending" }; // CREATED, ATTEMPTED (a declined card can be retried on the same order)
    } catch {
      return null;
    }
  }

  /** PROCESSED means the customer paid. Issue the policy exactly once, then report succeeded. */
  private async finalise(p: PaymentRow): Promise<RailResult> {
    if (!this.d.store.claimIssue(p.payment_id, this.d.now(), this.d.issueLeaseMs ?? ISSUE_LEASE_MS)) return { status: "pending" }; // another refresh holds the slot
    const res = await this.d.insurer.issue({ quote_ref: p.quote_ref, terms_hash: p.terms_hash, payment_ref: p.pine_order_id! });
    if (res.ok) { this.d.store.updatePayment(p.payment_id, { issue_state: "done" }); return { status: "succeeded" }; }
    if (res.retryable) { this.d.store.updatePayment(p.payment_id, { issue_state: "none" }); return { status: "pending" }; }
    this.d.store.updatePayment(p.payment_id, { issue_state: "rejected" });
    return { status: "failed", failure_code: `ISSUE_${res.code}` };
  }
}
