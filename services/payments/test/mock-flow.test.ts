import { describe, it, expect, afterEach } from "vitest";
import { makeHarness, type Harness } from "./helpers/app.js";
import { readyApproval } from "./helpers/flow.js";
import { AMOUNT, OTHER_HASH } from "./helpers/fixtures.js";

let h: Harness;
afterEach(async () => { await h.close(); });
const exec = (body: object) => h.app.inject({ method: "POST", url: "/payments/execute", payload: body });
const debits = () => h.fake.calls.filter((c) => c.method === "POST" && c.path === "/mpp/v1/debit").length;

describe("mock mode P3P 402 cycle", () => {
  it("AT1: consent -> mandate -> execute succeeds; replay returns the same receipt with one debit", async () => {
    h = await makeHarness();
    await readyApproval(h.app, h.clock, "apr_1");
    const r1 = await exec(h.execBody());
    expect(r1.statusCode).toBe(200);
    expect(r1.json()).toMatchObject({ status: "succeeded", mode: "mock", amount_paise: AMOUNT, failure_code: null });
    expect(r1.json().payment_id).toMatch(/^pay_/);
    expect(typeof r1.json().p3p_receipt).toBe("string");
    expect(debits()).toBe(1);
    const r2 = await exec(h.execBody());
    expect(r2.statusCode).toBe(200);
    expect(r2.json()).toEqual(r1.json());
    expect(debits()).toBe(1);
  });
  it("same idempotency key with different content is 409 IDEMPOTENCY_CONFLICT", async () => {
    h = await makeHarness();
    await readyApproval(h.app, h.clock, "apr_1");
    await exec(h.execBody());
    const r = await exec(h.execBody({ pay_url: h.payUrl + "?x=1" }));
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe("IDEMPOTENCY_CONFLICT");
  });
  it("without an active mandate: 409 MANDATE_NOT_ACTIVE and nothing outbound", async () => {
    h = await makeHarness();
    const r = await exec(h.execBody());
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe("MANDATE_NOT_ACTIVE");
    expect(h.merchantHits()).toBe(0);
    expect(h.fake.calls).toHaveLength(0);
  });
  it("AT4: merchant 409 TERMS_HASH_MISMATCH gives a failed receipt with the code surfaced and no debit", async () => {
    h = await makeHarness({ merchantTermsHash: OTHER_HASH });
    await readyApproval(h.app, h.clock, "apr_1");
    const r = await exec(h.execBody());
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ status: "failed", failure_code: "TERMS_HASH_MISMATCH", p3p_receipt: null });
    expect(debits()).toBe(0);
  });
  it("rejects a pay_url off the insurer-sim origin or for another quote (SSRF guard)", async () => {
    h = await makeHarness();
    await readyApproval(h.app, h.clock, "apr_1");
    for (const pay_url of ["http://evil.example/v1/quotes/Q-DEMO-1/pay", h.payUrl.replace("Q-DEMO-1", "Q-OTHER")]) {
      const r = await exec(h.execBody({ pay_url }));
      expect(r.statusCode).toBe(422);
      expect(r.json().error.code).toBe("PAY_URL_NOT_ALLOWED");
    }
    expect(h.merchantHits()).toBe(0);
  });
});
