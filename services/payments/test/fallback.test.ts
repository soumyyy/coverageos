import { describe, it, expect } from "vitest";
import { Store } from "../src/store.js";
import { makeFallbackHarness } from "./helpers/fallback.js";
import { AMOUNT } from "./helpers/fixtures.js";

describe("fallback_checkout execute (gate-then-checkout)", () => {
  it("F1: a valid token creates one plain CARD order and returns 202 pending with checkout_url", async () => {
    const h = makeFallbackHarness();
    const r = await h.exec();
    expect(r.statusCode).toBe(202);
    expect(r.json()).toMatchObject({
      status: "pending", mode: "fallback_checkout", amount_paise: AMOUNT, pine_order_id: "order_1",
      checkout_url: "https://checkout.example/?token=SECRET&x=1", failure_code: null,
    });
    expect(h.st.orders).toHaveLength(1);
    expect(h.st.orders[0]).toMatchObject({
      order_amount: { value: AMOUNT, currency: "INR" }, pre_auth: false, allowed_payment_methods: ["CARD"],
      integration_mode: "REDIRECT", merchant_order_reference: r.json().payment_id,
    });
    expect(h.st.orders[0].merchant_metadata).toEqual({ quote_ref: "Q-DEMO-1", terms_hash: expect.stringMatching(/^sha256:/) });
    expect(h.st.issues).toHaveLength(0);
  });
  it("F2: an invalid token (and a mismatching amount) makes no Pine call at all, not even auth", async () => {
    const h = makeFallbackHarness();
    for (const p of [{ gate_token: h.token({}, "wrong-secret") }, { gate_token: h.token({ exp: 1 }) }, { amount_paise: AMOUNT + 1 }]) {
      const r = await h.exec(p);
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe("GATE_TOKEN_INVALID");
    }
    expect(h.st.tokenCalls).toBe(0);
    expect(h.st.orders).toHaveLength(0);
  });
  it("F3: the same idempotency key returns the same receipt and creates no second order", async () => {
    const h = makeFallbackHarness();
    const a = await h.exec();
    const b = await h.exec();
    expect(b.statusCode).toBe(202);
    expect(b.json()).toEqual(a.json());
    expect(h.st.orders).toHaveLength(1);
  });
  it("F5: ATTEMPTED and CREATED stay pending on GET, and nothing is issued", async () => {
    const h = makeFallbackHarness();
    const id = (await h.exec()).json().payment_id;
    for (const s of ["CREATED", "ATTEMPTED"]) {
      h.st.orderStatus = s;
      const g = await h.app.inject({ url: `/payments/${id}` });
      expect(g.statusCode).toBe(202);
      expect(g.json().status).toBe("pending");
    }
    expect(h.st.issues).toHaveLength(0);
  });
  it("F6: FAILED surfaces Pine's error_detail.code; CANCELLED without one gets a derived code", async () => {
    const h = makeFallbackHarness();
    const id = (await h.exec()).json().payment_id;
    h.st.orderStatus = "FAILED"; h.st.errorCode = "PAYMENT_DECLINED";
    const g = await h.app.inject({ url: `/payments/${id}` });
    expect(g.statusCode).toBe(200);
    expect(g.json()).toMatchObject({ status: "failed", failure_code: "PAYMENT_DECLINED" });
    const h2 = makeFallbackHarness();
    const id2 = (await h2.exec()).json().payment_id;
    h2.st.orderStatus = "CANCELLED";
    expect((await h2.app.inject({ url: `/payments/${id2}` })).json()).toMatchObject({ status: "failed", failure_code: "PINE_ORDER_CANCELLED" });
    expect(h.st.issues).toHaveLength(0);
  });
  it("Pine order creation failure (422 PRE_AUTH_DISABLED style) gives a failed receipt with Pine's code", async () => {
    const { buildServer } = await import("../src/server.js");
    const { makeOutbound } = await import("../src/http.js");
    const { testConfig } = await import("./helpers/env.js");
    const { strictAgent } = await import("./helpers/mock-agent.js");
    const { makeClock } = await import("./helpers/clock.js");
    const { mintGateToken } = await import("./helpers/token.js");
    const { TERMS_HASH, QUOTE_REF } = await import("./helpers/fixtures.js");
    const agent = strictAgent();
    const pine = agent.get("https://pluraluat.v2.pinepg.in");
    pine.intercept({ path: "/api/auth/v1/token", method: "POST" }).reply(200, { access_token: "t", expires_at: "2099-01-01T00:00:00Z" }).persist();
    pine.intercept({ path: "/api/checkout/v1/orders", method: "POST" }).reply(422, { code: "OPERATION_NOT_ALLOWED", message: "PreAuth disabled for Merchant" });
    const clock = makeClock();
    const app = buildServer({
      config: testConfig({ PINE_MODE: "fallback_checkout", PINE_CLIENT_ID: "id", PINE_CLIENT_SECRET: "s", GRANTEX_API_KEY: "g", GRANTEX_AGENT_ID: "a", GRANTEX_REDIRECT_URI: "https://p.example/cb", INSURER_SIM_URL: "http://insurer.test" }),
      fetch: makeOutbound(agent), now: clock.now,
    });
    const exp = Math.floor(clock.now() / 1000) + 120;
    const r = await app.inject({ method: "POST", url: "/payments/execute", payload: {
      approval_id: "apr_1", quote_ref: QUOTE_REF, pay_url: `http://insurer.test/v1/quotes/${QUOTE_REF}/pay`, amount_paise: AMOUNT, terms_hash: TERMS_HASH, idempotency_key: "k",
      gate_token: mintGateToken({ approval_id: "apr_1", terms_hash: TERMS_HASH, quote_ref: QUOTE_REF, amount_paise: AMOUNT, exp }),
    } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ status: "failed", failure_code: "OPERATION_NOT_ALLOWED", checkout_url: null });
  });
  describe("orphan pending row (crash after insertPayment, before the order was recorded)", () => {
    it("a retry with the same key creates the order once, on the same payment, and later retries reuse it", async () => {
      const store = new Store(":memory:");
      const h = makeFallbackHarness({ store });
      const first = (await h.exec()).json();
      // Simulate the crash: the row exists but the order was never created or recorded.
      store.updatePayment(first.payment_id, { pine_order_id: null, checkout_url: null });
      h.st.orders.length = 0;
      const retry = await h.exec();
      expect(retry.statusCode).toBe(202);
      expect(retry.json()).toMatchObject({ payment_id: first.payment_id, pine_order_id: "order_1", checkout_url: expect.stringContaining("https://checkout.example/") });
      expect(h.st.orders).toHaveLength(1);
      expect(h.st.orders[0].merchant_order_reference).toBe(first.payment_id);
      await h.exec();
      expect(h.st.orders).toHaveLength(1);
    });
    it("a concurrent duplicate while the first call is still in flight does not create a second order", async () => {
      const h = makeFallbackHarness();
      await Promise.all([h.exec(), h.exec()]);
      expect(h.st.orders).toHaveLength(1);
    });
  });
  describe("replay after the token TTL", () => {
    it("the same key returns the stored receipt with no new order, even though the token has expired", async () => {
      const h = makeFallbackHarness();
      const body = h.body();
      const a = await h.app.inject({ method: "POST", url: "/payments/execute", payload: body });
      h.clock.advance(121_000);
      const b = await h.app.inject({ method: "POST", url: "/payments/execute", payload: body });
      expect(b.statusCode).toBe(202);
      expect(b.json()).toEqual(a.json());
      expect(h.st.orders).toHaveLength(1);
    });
    it("an expired token with a NEW key is still 403 and makes no Pine call", async () => {
      const h = makeFallbackHarness();
      const body = h.body();
      await h.app.inject({ method: "POST", url: "/payments/execute", payload: body });
      h.clock.advance(121_000);
      const r = await h.app.inject({ method: "POST", url: "/payments/execute", payload: { ...body, idempotency_key: "idem-2" } });
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe("GATE_TOKEN_INVALID");
      expect(h.st.orders).toHaveLength(1);
    });
    it("an expired token that does not match the stored payment (other amount) or has a bad signature is 403, never the receipt", async () => {
      const h = makeFallbackHarness();
      const body = h.body();
      await h.app.inject({ method: "POST", url: "/payments/execute", payload: body });
      const stale = h.token({ amount_paise: AMOUNT + 1 }); // validly signed now, expires below
      const forged = h.token({}, "wrong-secret");
      h.clock.advance(121_000);
      for (const p of [{ ...body, amount_paise: AMOUNT + 1, gate_token: stale }, { ...body, gate_token: forged }]) {
        const r = await h.app.inject({ method: "POST", url: "/payments/execute", payload: p });
        expect(r.statusCode).toBe(403);
      }
      expect(h.st.orders).toHaveLength(1);
    });
  });
});
