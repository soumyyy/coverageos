import { describe, it, expect } from "vitest";
import { Store, type PaymentRow } from "../src/store.js";

const pay = (over: Partial<PaymentRow> = {}): PaymentRow => ({
  payment_id: "pay_1", approval_id: "apr_1", idempotency_key: "k1", fingerprint: "f", quote_ref: "Q1",
  pay_url: "http://x/v1/quotes/Q1/pay", terms_hash: "sha256:" + "a".repeat(64), amount_paise: 100, mode: "mock",
  status: "pending", p3p_receipt: null, pine_order_id: null, checkout_url: null, failure_code: null,
  issue_state: "none", issue_claimed_at: null, created_at: 1_000, updated_at: 1_000, ...over,
});

describe("store", () => {
  it("round-trips a payment and enforces unique idempotency keys", () => {
    const s = new Store(":memory:");
    s.insertPayment(pay());
    expect(s.getPaymentByKey("k1")?.payment_id).toBe("pay_1");
    expect(() => s.insertPayment(pay({ payment_id: "pay_2" }))).toThrow(/UNIQUE/);
    s.updatePayment("pay_1", { status: "succeeded", pine_order_id: "o1", updated_at: 2_000 });
    expect(s.getPayment("pay_1")).toMatchObject({ status: "succeeded", pine_order_id: "o1" });
    expect(s.findPayment({ order_id: "o1" })?.payment_id).toBe("pay_1");
    expect(s.findPayment({ ref: "Q1" })?.payment_id).toBe("pay_1");
  });
  it("claimIssue succeeds exactly once", () => {
    const s = new Store(":memory:");
    s.insertPayment(pay());
    expect(s.claimIssue("pay_1", 1_000, 30_000)).toBe(true);
    expect(s.claimIssue("pay_1", 1_000, 30_000)).toBe(false);
    expect(s.claimIssue("pay_1", 30_999, 30_000)).toBe(false); // lease still held
    expect(s.claimIssue("pay_1", 31_000, 30_000)).toBe(true); // lease expired: reclaimable exactly once
    expect(s.claimIssue("pay_1", 31_000, 30_000)).toBe(false);
  });
  it("maps a row to a Receipt with ISO created_at", () => {
    const s = new Store(":memory:");
    const r = s.toReceipt(pay({ checkout_url: "https://c/x", failure_code: null }));
    expect(r).toEqual({
      payment_id: "pay_1", amount_paise: 100, created_at: "1970-01-01T00:00:01.000Z", mode: "mock", status: "pending",
      p3p_receipt: null, pine_order_id: null, checkout_url: "https://c/x", failure_code: null,
    });
  });
  it("stores consents and mandates and finds the active mandate", () => {
    const s = new Store(":memory:");
    s.insertConsent({
      consent_id: "con_1", approval_id: "apr_1", terms_hash: "h", max_txn_paise: 5, expires_at: "2027-01-01T00:00:00Z",
      return_url: "http://r", status: "pending", terms_binding: "local", provider_ref: "req", state: "st",
      grant_id: null, grant_token: null, created_at: 1,
    });
    s.insertMandate({ mandate_id: "mnd_1", approval_id: "apr_1", consent_id: "con_1", amount_paise: 5, rail: "UPI_OTM", status: "pending", provider_ref: "ref", created_at: 1 });
    expect(s.activeMandateForApproval("apr_1")).toBeUndefined();
    s.updateMandate("mnd_1", { status: "active" });
    expect(s.activeMandateForApproval("apr_1")?.mandate_id).toBe("mnd_1");
    expect(s.getConsentByState("st")?.consent_id).toBe("con_1");
  });
  it("has no PII columns", () => {
    const s = new Store(":memory:");
    const cols = s.allColumnNames().join(" ");
    expect(cols).not.toMatch(/mobile|phone|vpa|email|card|pan|name/);
  });
});
