import { createHash } from "node:crypto";
import { canonicalJson } from "@coverageos/contracts";
import { RAIL_CAP_PAISE, type Config } from "./config.js";
import { AppError } from "./errors.js";
import { verifyGateToken } from "./gate.js";
import { newId } from "./ids.js";
import type { PayRail, RailResult } from "./rails/types.js";
import type { PaymentReceipt } from "./types.js";
import type { MandateRow, PaymentRow, Store } from "./store.js";

export interface ExecuteBody {
  approval_id: string; gate_token: string; quote_ref: string; pay_url: string;
  amount_paise: number; terms_hash: string; idempotency_key: string;
}

const fingerprint = (b: ExecuteBody) =>
  createHash("sha256").update(canonicalJson({ approval_id: b.approval_id, quote_ref: b.quote_ref, pay_url: b.pay_url, amount_paise: b.amount_paise, terms_hash: b.terms_hash })).digest("hex");

export class PaymentService {
  /** Payments whose rail call is running in this process (a crash empties it, which is what makes an orphan resumable). */
  private inFlight = new Set<string>();
  constructor(private d: { config: Config; store: Store; rail: PayRail; now: () => number; sleep: (ms: number) => Promise<void> }) {}

  /**
   * Verifies signature and body/token agreement. Expiry is reported, not thrown, so that execute() can let a
   * late replay of an already-recorded payment return its stored receipt (nothing outbound is involved).
   */
  private checkGate(b: ExecuteBody): { expired: boolean } {
    const nowS = Math.floor(this.d.now() / 1000);
    const verdict = verifyGateToken(b.gate_token, { secret: this.d.config.gateSecret, nowS, ignoreExpiry: true });
    if (!verdict.valid) throw new AppError(403, "GATE_TOKEN_INVALID", "gate token rejected", { reason: verdict.reason });
    const claims = verdict.payload;
    const mismatched = (["approval_id", "terms_hash", "quote_ref", "amount_paise"] as const).filter((k) => claims[k] !== b[k]);
    if (mismatched.length) throw new AppError(403, "GATE_TOKEN_INVALID", "request does not match the gate token", { mismatched });
    return { expired: nowS >= claims.exp };
  }

  private checkPayUrl(b: ExecuteBody): void {
    let u: URL;
    try { u = new URL(b.pay_url); } catch { throw new AppError(422, "PAY_URL_NOT_ALLOWED", "pay_url is not a URL"); }
    const allowed = new URL(this.d.config.insurerSimUrl).origin;
    if (u.origin !== allowed || u.pathname !== `/v1/quotes/${b.quote_ref}/pay`) {
      throw new AppError(422, "PAY_URL_NOT_ALLOWED", "pay_url must be the insurer-sim pay route for this quote");
    }
    if (b.amount_paise > RAIL_CAP_PAISE) throw new AppError(422, "AMOUNT_EXCEEDS_RAIL_CAP", "amount exceeds the rail cap");
  }

  async execute(b: ExecuteBody): Promise<{ status: 200 | 202; receipt: PaymentReceipt }> {
    const { expired } = this.checkGate(b); // 403, nothing outbound
    const fp = fingerprint(b);
    const existing = this.d.store.getPaymentByKey(b.idempotency_key);
    if (expired) {
      // Only a replay of the very same recorded payment (same approval, quote, pay_url, amount, terms) may outlive the token.
      if (existing && existing.fingerprint === fp) return this.respond(existing);
      throw new AppError(403, "GATE_TOKEN_INVALID", "gate token rejected", { reason: "expired" });
    }
    this.checkPayUrl(b);          // 422, nothing outbound
    if (existing) {
      if (existing.fingerprint !== fp) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "idempotency_key was used with a different request");
      return this.respond(await this.resumeOrphan(existing));
    }
    const mandate = this.d.rail.needsMandate ? this.d.store.activeMandateForApproval(b.approval_id) ?? null : null;
    if (this.d.rail.needsMandate && !mandate) throw new AppError(409, "MANDATE_NOT_ACTIVE", "no active mandate for this approval");
    const grantToken = mandate ? this.d.store.getConsent(mandate.consent_id)?.grant_token ?? null : null;

    const t = this.d.now();
    let row: PaymentRow = {
      payment_id: newId("pay", t), approval_id: b.approval_id, idempotency_key: b.idempotency_key, fingerprint: fp,
      quote_ref: b.quote_ref, pay_url: b.pay_url, terms_hash: b.terms_hash, amount_paise: b.amount_paise, mode: this.d.config.mode,
      status: "pending", p3p_receipt: null, pine_order_id: null, checkout_url: null, failure_code: null,
      issue_state: "none", issue_claimed_at: null, created_at: t, updated_at: t,
    };
    this.d.store.insertPayment(row); // synchronous: a concurrent duplicate now sees this row
    return this.respond(await this.runRail(row, mandate, grantToken));
  }

  private async runRail(row: PaymentRow, mandate: MandateRow | null, grantToken: string | null): Promise<PaymentRow> {
    this.inFlight.add(row.payment_id);
    try {
      let result: RailResult;
      try {
        result = await this.d.rail.execute({ payment: row, mandate, grantToken });
      } catch {
        result = { status: "failed", failure_code: "RAIL_ERROR" };
      }
      row = this.apply(row, result);
      if (row.status === "pending" && this.d.rail.pollOnExecute) row = await this.pollDebit(row);
      return row;
    } finally {
      this.inFlight.delete(row.payment_id);
    }
  }

  /** A pending row with nothing recorded and no call in flight was orphaned by a crash: run the rail call it never made. */
  private async resumeOrphan(row: PaymentRow): Promise<PaymentRow> {
    if (!this.d.rail.resumable || row.status !== "pending" || row.pine_order_id || row.checkout_url || this.inFlight.has(row.payment_id)) return row;
    return this.runRail(row, null, null);
  }

  private async pollDebit(row: PaymentRow): Promise<PaymentRow> {
    const deadline = this.d.now() + 30_000;
    while (row.status === "pending" && this.d.now() < deadline) {
      await this.d.sleep(1_000);
      const r = await this.d.rail.refresh(row);
      if (r) row = this.apply(row, r);
    }
    return row;
  }

  /** Pending payments are reconciled with Pine on every read; terminal ones are returned as stored. */
  async refreshByRow(row: PaymentRow): Promise<PaymentRow> {
    if (row.status !== "pending") return row;
    const r = await this.d.rail.refresh(row);
    return r ? this.apply(row, r) : row;
  }

  async get(id: string): Promise<{ status: 200 | 202; receipt: PaymentReceipt }> {
    const row = this.d.store.getPayment(id);
    if (!row) throw new AppError(404, "PAYMENT_NOT_FOUND", "payment not found");
    return this.respond(await this.refreshByRow(row));
  }

  protected apply(row: PaymentRow, r: RailResult): PaymentRow {
    const cur = this.d.store.getPayment(row.payment_id);
    if (cur && cur.status !== "pending" && row.status === "pending") return cur; // never downgrade a terminal payment (racing refreshes)
    const patch: Partial<PaymentRow> = { status: r.status, updated_at: this.d.now() };
    if (r.p3p_receipt !== undefined) patch.p3p_receipt = r.p3p_receipt;
    if (r.pine_order_id !== undefined) patch.pine_order_id = r.pine_order_id;
    if (r.checkout_url !== undefined) patch.checkout_url = r.checkout_url;
    if (r.failure_code !== undefined) patch.failure_code = r.failure_code;
    this.d.store.updatePayment(row.payment_id, patch);
    return { ...row, ...patch };
  }

  protected respond(row: PaymentRow): { status: 200 | 202; receipt: PaymentReceipt } {
    return { status: row.status === "pending" ? 202 : 200, receipt: this.d.store.toReceipt(row) };
  }
}
