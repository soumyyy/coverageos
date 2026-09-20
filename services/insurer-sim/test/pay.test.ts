import { describe, it, expect } from "vitest";
import type { MerchantEngine } from "../src/merchant/types.js";
import { FIXED_NOW, decodeB64Json, newQuote, payCycle, testServer } from "./helpers.js";

const spyMerchant = (): MerchantEngine & { calls: number } => {
  const m = { calls: 0, mode: "mock" as const, decide: async () => { m.calls += 1; throw new Error("must not be called"); } };
  return m;
};
const pay = (app: ReturnType<typeof testServer>, ref: string, hash?: string, extra: Record<string, string> = {}) =>
  app.inject({ method: "POST", url: `/v1/quotes/${ref}/pay`, headers: { ...(hash ? { "x-coverageos-terms-hash": hash } : {}), ...extra } });

describe("P3P merchant route (mock mode)", () => {
  it("wrong terms hash returns 409 and never issues a 402", async () => {
    const spy = spyMerchant();
    const app = testServer({}, { merchant: spy });
    const ft = await newQuote(app);
    const res = await pay(app, ft.quote_ref, "sha256:" + "0".repeat(64));
    expect([res.statusCode, res.json().error.code]).toEqual([409, "TERMS_HASH_MISMATCH"]);
    expect(res.headers["www-authenticate"]).toBeUndefined();
    expect(spy.calls).toBe(0);
    const missing = await pay(app, ft.quote_ref);
    expect(missing.statusCode).toBe(409);
    expect(spy.calls).toBe(0);
  });

  it("without a credential the route answers 402 with a challenge committed to the terms and the premium", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    const res = await pay(app, ft.quote_ref, ft.terms_hash);
    expect(res.statusCode).toBe(402);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    const ch = decodeB64Json(String(res.headers["www-authenticate"]).slice("Payment ".length));
    expect(ch.request.amount).toBe("52000.00");
    expect(ch.request.currency).toBe("INR");
    expect(ch.request.resource).toBe(`/v1/quotes/${ft.quote_ref}/pay?terms_hash=${ft.terms_hash}`);
    expect(ch.id).toMatch(/^ch_[0-9a-f]{64}$/);
    expect(res.json()).toMatchObject({ status: 402, challengeId: ch.id });
  });

  it("mock-mode cycle completes and returns a Payment-Receipt and issuance", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    const { r1, r2, challenge } = await payCycle(app, ft.quote_ref, ft.terms_hash);
    expect(r1.statusCode).toBe(402);
    expect(r2.statusCode).toBe(200);
    const receipt = decodeB64Json(String(r2.headers["payment-receipt"]).slice("Payment ".length));
    expect(receipt).toMatchObject({
      status: "success", challengeId: challenge.id, merchantOrderReference: ft.quote_ref,
      settlement: { amount: "52000.00", currency: "INR" }, paymentMethod: "OTM",
    });
    expect(r2.json().issuance).toMatchObject({ premium_paise: 5_200_000, product_id: "test-flagship", sum_insured_paise: 100_000_000 });
    const stored = await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` });
    expect(stored.json().payment_ref).toBe(receipt.reference);
  });

  it("charges the mutated premium after a scenario flip", async () => {
    const app = testServer();
    await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "room_rent_modified" } });
    const ft = await newQuote(app);
    const { r1, r2 } = await payCycle(app, ft.quote_ref, ft.terms_hash);
    expect(decodeB64Json(String(r1.headers["www-authenticate"]).slice(8)).request.amount).toBe("49400.00");
    expect(r2.json().issuance.premium_paise).toBe(4_940_000);
  });

  it("a tampered challenge gets a fresh 402 and no issuance", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    const { r2 } = await payCycle(app, ft.quote_ref, ft.terms_hash, (c) => { c.request.amount = "1.00"; });
    expect(r2.statusCode).toBe(402);
    expect(r2.json().detail).toMatch(/invalid credential/);
    expect((await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` })).statusCode).toBe(404);
  });

  it("an expired challenge gets a fresh 402", async () => {
    let now = FIXED_NOW;
    const app = testServer({ now: () => now });
    const ft = await newQuote(app);
    const r1 = await pay(app, ft.quote_ref, ft.terms_hash);
    const challenge = decodeB64Json(String(r1.headers["www-authenticate"]).slice(8));
    now = new Date(FIXED_NOW.getTime() + 301_000);
    const credential = "Payment " + Buffer.from(JSON.stringify({ challenge, source: "PHONE_01",
      payload: { type: "token", token: "ptok_mock_1", payment_method: "OTM" } })).toString("base64url");
    const r2 = await pay(app, ft.quote_ref, ft.terms_hash, { "p3p-credential": credential });
    expect(r2.statusCode).toBe(402);
    expect(r2.json().detail).toMatch(/expired/);
  });

  it("a credential without a payment token is refused with a 402", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    const r1 = await pay(app, ft.quote_ref, ft.terms_hash);
    const challenge = decodeB64Json(String(r1.headers["www-authenticate"]).slice(8));
    const credential = "Payment " + Buffer.from(JSON.stringify({ challenge, source: "PHONE_01", payload: { type: "token", token: "", payment_method: "OTM" } })).toString("base64url");
    expect((await pay(app, ft.quote_ref, ft.terms_hash, { "p3p-credential": credential })).statusCode).toBe(402);
    expect((await pay(app, ft.quote_ref, ft.terms_hash, { "p3p-credential": "garbage" })).statusCode).toBe(402);
  });

  it("after issuance the pay route answers 409 ALREADY_ISSUED without a challenge", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    await payCycle(app, ft.quote_ref, ft.terms_hash);
    const res = await pay(app, ft.quote_ref, ft.terms_hash);
    expect([res.statusCode, res.json().error.code]).toEqual([409, "ALREADY_ISSUED"]);
    expect(res.headers["www-authenticate"]).toBeUndefined();
  });

  it("accepts a POST with content-type json and an empty body, and 404s an unknown quote", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    const res = await app.inject({ method: "POST", url: `/v1/quotes/${ft.quote_ref}/pay`,
      headers: { "content-type": "application/json", "x-coverageos-terms-hash": ft.terms_hash } });
    expect(res.statusCode).toBe(402);
    expect((await pay(app, "qr_NOPE", "sha256:x")).json().error.code).toBe("QUOTE_NOT_FOUND");
  });

  it("fallback_checkout mode has no P3P route: 501", async () => {
    const app = testServer({ merchantMode: "fallback_checkout" });
    const ft = await newQuote(app);
    const res = await pay(app, ft.quote_ref, ft.terms_hash);
    expect([res.statusCode, res.json().error.code]).toEqual([501, "MERCHANT_MODE_NO_P3P"]);
    expect((await app.inject({ method: "GET", url: "/health" })).json().merchant_mode).toBe("fallback_checkout");
  });
});
