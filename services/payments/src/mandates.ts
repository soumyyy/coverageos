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
