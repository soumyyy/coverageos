import { Amount, PaymentGateway, PaymentMethod, PineLabsOnlineP3P } from "p3p-server-sdk";
import type { Config } from "./config.js";
import type { Fetch } from "./http.js";
import { AppError } from "./errors.js";
import { newId } from "./ids.js";
import type { ConsentRow, MandateStatus, Store } from "./store.js";

export interface MandateCreated { mandate_id: string; rail: string; status: MandateStatus; deep_link?: string; qr_png_base64?: string | null }
export interface MandateState { mandate_id: string; status: MandateStatus; amount_paise: number | null }

export interface MandateRail {
  create(i: { approval_id: string; consent: ConsentRow; amount_paise: number }): Promise<MandateCreated>;
  get(id: string): Promise<MandateState>;
}

const MOCK_ACTIVE_MS = 2_000;
// 1x1 transparent PNG stand-in for the QR image in mock mode.
const MOCK_QR_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

export class MockMandates implements MandateRail {
  constructor(private d: { store: Store; now: () => number }) {}
  async create(i: { approval_id: string; consent: ConsentRow; amount_paise: number }): Promise<MandateCreated> {
    const id = newId("mnd", this.d.now());
    this.d.store.insertMandate({
      mandate_id: id, approval_id: i.approval_id, consent_id: i.consent.consent_id, amount_paise: i.amount_paise,
      rail: "UPI_OTM", status: "pending", provider_ref: `mock_sub_${id}`, created_at: this.d.now(),
    });
    return { mandate_id: id, rail: "UPI_OTM", status: "pending", deep_link: `upi://mandate?mock=1&ref=${id}`, qr_png_base64: MOCK_QR_PNG };
  }
  async get(id: string): Promise<MandateState> {
    const m = this.d.store.getMandate(id);
    if (!m) throw new AppError(404, "MANDATE_NOT_FOUND", "mandate not found");
    if (m.status === "pending" && this.d.now() - m.created_at >= MOCK_ACTIVE_MS) {
      this.d.store.updateMandate(id, { status: "active" });
      return { mandate_id: id, status: "active", amount_paise: m.amount_paise };
    }
    return { mandate_id: id, status: m.status, amount_paise: m.amount_paise };
  }
}

/** fallback_checkout: there is no mandate, the customer pays at checkout after the gate says MATCHED. */
export class NoopMandates implements MandateRail {
  async create(): Promise<MandateCreated> { return { mandate_id: "checkout", rail: "CHECKOUT", status: "active" }; }
  async get(): Promise<MandateState> { return { mandate_id: "checkout", status: "active", amount_paise: null }; }
}

export class SandboxMandates implements MandateRail {
  constructor(private d: { config: Config; store: Store; fetch: Fetch; now: () => number }) {}

  private server() {
    const { config } = this.d;
    return PineLabsOnlineP3P.create({
      clientId: config.pine.clientId, clientSecret: config.pine.clientSecret, merchantId: config.pine.merchantId,
      env: config.pine.baseUrl as never, realm: config.pine.baseUrl, paymentGateway: PaymentGateway.PineLabsOnline,
      availablePaymentMethods: [PaymentMethod.OTM], fetch: this.d.fetch, maxRetries: 0,
    } as never);
  }

  async create(i: { approval_id: string; consent: ConsentRow; amount_paise: number }): Promise<MandateCreated> {
    const mobile = this.d.config.pine.testMobile;
    if (!mobile) throw new AppError(503, "PINE_TEST_MOBILE_NOT_SET", "PINE_TEST_MOBILE is required for sandbox mandates");
    const id = newId("mnd", this.d.now());
    let m: any;
    try {
      m = await this.server().createMandate({
        paymentMethod: PaymentMethod.OTM, mobileNumber: mobile, amount: new Amount(i.amount_paise, "INR"),
        validityInDays: 7, description: `CoverageOS ${i.approval_id}`, idempotencyKey: `mandate-${id}`,
        merchantMetadata: { approval_id: i.approval_id, terms_hash: i.consent.terms_hash },
      } as never);
    } catch (e) {
      throw new AppError(502, "PINE_MANDATE_FAILED", "Pine mandate creation failed", { upstream_code: typeof (e as any)?.code === "string" ? (e as any).code : null });
    }
    const ref = String(m.mandate_id ?? m.payment_method_reference_id);
    this.d.store.insertMandate({
      mandate_id: id, approval_id: i.approval_id, consent_id: i.consent.consent_id, amount_paise: i.amount_paise,
      rail: "UPI_OTM", status: "pending", provider_ref: ref, created_at: this.d.now(),
    });
    const link = m.challenge?.deep_link ?? m.challenge?.redirect_url ?? m.challenge_url ?? m.redirect_url;
    return { mandate_id: id, rail: "UPI_OTM", status: "pending", deep_link: link, qr_png_base64: null };
  }

  async get(id: string): Promise<MandateState> {
    const row = this.d.store.getMandate(id);
    if (!row) throw new AppError(404, "MANDATE_NOT_FOUND", "mandate not found");
    if (row.status === "pending" && row.provider_ref) {
      try {
        const m: any = await this.server().getMandate(row.provider_ref);
        const s = String(m.payment_status ?? m.status ?? "").toUpperCase();
        const next: MandateStatus | null = /^(ACTIVE|APPROVED|SUCCESS)$/.test(s) ? "active" : /^(FAILED|REJECTED)$/.test(s) ? "failed" : s === "EXPIRED" ? "expired" : null;
        if (next) { this.d.store.updateMandate(id, { status: next }); return { mandate_id: id, status: next, amount_paise: row.amount_paise }; }
      } catch { /* transient: report the stored status */ }
    }
    return { mandate_id: id, status: row.status, amount_paise: row.amount_paise };
  }
}
