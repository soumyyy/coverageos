import { PineLabsOnlineClient, decodeReceipt } from "p3p-client-sdk";
import { PaymentGateway, PaymentMethod, PineLabsOnlineP3P } from "p3p-server-sdk";
import type { Mode } from "@coverageos/contracts";
import type { Config } from "../config.js";
import type { Fetch } from "../http.js";
import type { PineHttp } from "../pine-http.js";
import type { MandateRow, PaymentRow } from "../store.js";
import type { PayRail, RailResult } from "./types.js";

export const committedTermsHash = (challenge: { request: { resource: string } }): string | null =>
  new URL(challenge.request.resource, "http://x").searchParams.get("terms_hash");

export function mapDebitStatus(raw: any): RailResult {
  const s = String(raw?.status ?? raw?.payment_status ?? "").toUpperCase();
  if (s === "SUCCESS") return { status: "succeeded", pine_order_id: raw?.order_id ?? null };
  if (s === "FAILED") return { status: "failed", failure_code: "DEBIT_FAILED" };
  return { status: "pending" }; // PENDING, CREATED, OMS_PAYMENT_SUBMITTED, PROCESSING, unknown
}

const MOCK_MOBILE = "9999999999"; // placeholder, only ever reaches the in-process fake

export class P3PPayRail implements PayRail {
  readonly needsMandate = true;
  readonly pollOnExecute = true;
  readonly resumable = false; // a debit may already have been submitted; never re-submit
  constructor(private d: { mode: Extract<Mode, "mock" | "sandbox">; config: Config; fetch: Fetch; pine: PineHttp | null }) {}

  async ping(): Promise<boolean> {
    if (!this.d.pine) return true;
    try { await this.d.pine.token(); return true; } catch { return false; }
  }

  async refresh(p: PaymentRow): Promise<RailResult | null> {
    try {
      const { config } = this.d;
      const server = PineLabsOnlineP3P.create({
        clientId: config.pine.clientId, clientSecret: config.pine.clientSecret, merchantId: config.pine.merchantId || undefined,
        env: config.pine.baseUrl as never, realm: config.pine.baseUrl, paymentGateway: PaymentGateway.PineLabsOnline,
        availablePaymentMethods: [PaymentMethod.OTM], fetch: this.d.fetch, maxRetries: 0,
      } as never);
      return mapDebitStatus(await server.getDebitStatus(p.quote_ref));
    } catch {
      return null;
    }
  }

  async execute(i: { payment: PaymentRow; mandate: MandateRow | null; grantToken: string | null }): Promise<RailResult> {
    const { config } = this.d;
    const client = PineLabsOnlineClient.create({
      clientId: config.pine.clientId, clientSecret: config.pine.clientSecret,
      env: config.pine.baseUrl as never, maxRetries: 0, fetch: this.d.fetch,
      // Agent-side guard: no Pine token is minted unless the signed challenge commits to the approved terms.
      onChallenge: (ch: any) => {
        if (committedTermsHash(ch) !== i.payment.terms_hash) throw new Error("CHALLENGE_TERMS_MISMATCH");
      },
    } as never);
    try {
      const res = await client.post(i.payment.pay_url, { headers: { "X-CoverageOS-Terms-Hash": i.payment.terms_hash } }, {
        mobileNumber: this.d.mode === "mock" ? MOCK_MOBILE : config.pine.testMobile,
        paymentMethod: PaymentMethod.OTM,
        ...(i.mandate?.provider_ref ? { paymentMethodReferenceId: i.mandate.provider_ref } : {}),
        ...(i.grantToken ? { grantexToken: i.grantToken } : {}),
      } as never);
      const text = await res.text();
      let body: any = null;
      try { body = JSON.parse(text); } catch { /* non-JSON body */ }
      if (res.status === 202) return { status: "pending" };
      if (res.status !== 200) return { status: "failed", failure_code: body?.code ?? body?.error?.code ?? `MERCHANT_HTTP_${res.status}` };
      const header = res.headers.get("payment-receipt");
      if (!header) return { status: "failed", failure_code: "MISSING_PAYMENT_RECEIPT" };
      const decoded: any = decodeReceipt(header);
      // The receipt is unsigned base64url JSON (spike §2.6): sanity-check it, and reconcile via debit status when polling.
      if (decoded?.status !== "success") return { status: "failed", failure_code: "RECEIPT_NOT_SUCCESS" };
      if (decoded?.settlement?.amount !== (i.payment.amount_paise / 100).toFixed(2)) return { status: "failed", failure_code: "RECEIPT_AMOUNT_MISMATCH" };
      return { status: "succeeded", p3p_receipt: header, pine_order_id: decoded.orderId ?? null };
    } catch (e) {
      const err = e as { message?: string; code?: unknown };
      if (err.message?.startsWith("CHALLENGE_TERMS_MISMATCH")) return { status: "failed", failure_code: "CHALLENGE_TERMS_MISMATCH" };
      return { status: "failed", failure_code: typeof err.code === "string" ? err.code : "PINE_ERROR" };
    }
  }
}
