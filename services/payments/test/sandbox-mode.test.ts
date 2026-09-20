import { describe, it, expect } from "vitest";
import { buildServer } from "../src/server.js";
import { Store } from "../src/store.js";
import { makeOutbound } from "../src/http.js";
import { testConfig } from "./helpers/env.js";
import { makeClock } from "./helpers/clock.js";
import { strictAgent } from "./helpers/mock-agent.js";
import { AMOUNT, TERMS_HASH } from "./helpers/fixtures.js";

const PINE = "https://pluraluat.v2.pinepg.in";
const MOBILE = "9000000000"; // placeholder
const env = {
  PINE_MODE: "sandbox", PINE_CLIENT_ID: "id", PINE_CLIENT_SECRET: "sec", PINE_MERCHANT_ID: "m1", GRANTEX_API_KEY: "gx",
  GRANTEX_AGENT_ID: "ag_1", GRANTEX_REDIRECT_URI: "https://payments.example/grantex/callback", PINE_TEST_MOBILE: MOBILE,
};

function setup(mandateStatus: string) {
  const agent = strictAgent();
  const pine = agent.get(PINE);
  const sent: any = {};
  pine.intercept({ path: "/api/auth/v1/token", method: "POST" }).reply(200, { access_token: "t", expires_at: "2099-01-01T00:00:00Z" }).persist();
  pine.intercept({ path: "/mpp/v1/pre-authorize", method: "POST" }).reply((o) => {
    sent.body = JSON.parse(String(o.body));
    return { statusCode: 200, data: {
      payment_method: "OTM", payment_method_reference_id: "v1-sub-1", customer: { customer_id: "c1", mobile_number: "******0000" },
      challenge_url: "https://checkout.example/?token=X&subscription_id=v1-sub-1", status: "PENDING",
      amount: { value: AMOUNT, currency: "INR" }, order_id: "v1-1", validity_in_days: 7, expiry_at: "2026-10-02T00:00:00Z",
    } };
  });
  pine.intercept({ path: "/mpp/v1/authorization/v1-sub-1", method: "GET" }).reply(200, {
    payment_method: "OTM", payment_method_reference_id: "v1-sub-1", status: mandateStatus, payment_status: mandateStatus, amount: { value: AMOUNT, currency: "INR" },
  }).persist();
  const store = new Store(":memory:");
  store.insertConsent({
    consent_id: "con_1", approval_id: "apr_1", terms_hash: TERMS_HASH, max_txn_paise: AMOUNT, expires_at: "2026-09-26T10:00:00Z", return_url: "http://r",
    status: "granted", terms_binding: "local", provider_ref: "r", state: "s", grant_id: "g", grant_token: "grant.jwt", created_at: 1,
  });
  const clock = makeClock();
  const app = buildServer({ config: testConfig(env), store, fetch: makeOutbound(agent), now: clock.now });
  return { app, store, sent };
}

describe("sandbox mode (OTM behind the same interface)", () => {
  it("health reports mode sandbox", async () => {
    const { app } = setup("PENDING");
    // Pine token is intercepted, so the ping succeeds.
    expect((await app.inject({ url: "/health" })).json()).toEqual({ ok: true, mode: "sandbox", pine_reachable: true });
  });
  it("creates a pending OTM mandate with Pine's hosted approval link and stores no mobile number", async () => {
    const { app, store, sent } = setup("PENDING");
    const r = await app.inject({ method: "POST", url: "/mandates", payload: { approval_id: "apr_1", consent_id: "con_1", amount_paise: AMOUNT } });
    expect(r.statusCode).toBe(201);
    const m = r.json();
    expect(m).toMatchObject({ rail: "UPI_OTM", status: "pending", qr_png_base64: null });
    expect(m.mandate_id).toMatch(/^mnd_/);
    expect(m.deep_link).toContain("subscription_id=v1-sub-1");
    expect(sent.body.amount).toEqual({ value: AMOUNT, currency: "INR" });
    expect(sent.body.customer.mobile_number).toBe(MOBILE);
    expect(JSON.stringify(store.getMandate(m.mandate_id))).not.toContain(MOBILE);
  });
  it("GET /mandates/:id maps Pine ACTIVE to active", async () => {
    const { app } = setup("ACTIVE");
    const m = (await app.inject({ method: "POST", url: "/mandates", payload: { approval_id: "apr_1", consent_id: "con_1", amount_paise: AMOUNT } })).json();
    const g = await app.inject({ url: `/mandates/${m.mandate_id}` });
    expect(g.json()).toEqual({ mandate_id: m.mandate_id, status: "active", amount_paise: AMOUNT });
  });
  it("missing PINE_TEST_MOBILE is a clear 503, not a crash", async () => {
    const agent = strictAgent();
    const store = new Store(":memory:");
    store.insertConsent({
      consent_id: "con_1", approval_id: "apr_1", terms_hash: TERMS_HASH, max_txn_paise: AMOUNT, expires_at: "2026-09-26T10:00:00Z", return_url: "http://r",
      status: "granted", terms_binding: "local", provider_ref: "r", state: "s", grant_id: "g", grant_token: "t", created_at: 1,
    });
    const app = buildServer({ config: testConfig({ ...env, PINE_TEST_MOBILE: "" }), store, fetch: makeOutbound(agent), now: makeClock().now });
    const r = await app.inject({ method: "POST", url: "/mandates", payload: { approval_id: "apr_1", consent_id: "con_1", amount_paise: AMOUNT } });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("PINE_TEST_MOBILE_NOT_SET");
  });
});
