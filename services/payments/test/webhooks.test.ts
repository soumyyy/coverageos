import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { verifyPineWebhook } from "../src/webhook-signature.js";
import { buildServer } from "../src/server.js";
import { Store } from "../src/store.js";
import { testConfig } from "./helpers/env.js";
import { makeClock } from "./helpers/clock.js";

// Pine's published example vector (docs: developer-tools/webhooks/signature-verification)
const V = { secret: "YWJjMTIzNA==", id: "msg_2nEfCaUDn9fynC9Kz2upo1QSydl", ts: "1728543028", body: '{"payload":"payload"}', sig: "v1,Ns46HrH+Nfu9dZtBUVvSLyrOD5JH0SAGlNo3M5yobfQ=" };

describe("verifyPineWebhook", () => {
  const ok = (over: object = {}) => verifyPineWebhook({ secretB64: V.secret, id: V.id, timestamp: V.ts, signatureHeader: V.sig, rawBody: V.body, nowSec: 1728543028, ...over });
  it("reproduces the docs vector", () => { expect(ok()).toBe(true); });
  it("accepts one valid entry among several", () => { expect(ok({ signatureHeader: `v1,AAAA ${V.sig}` })).toBe(true); });
  it("rejects a changed body, wrong secret and unsupported version", () => {
    expect(ok({ rawBody: '{"payload":"x"}' })).toBe(false);
    expect(ok({ secretB64: Buffer.from("other").toString("base64") })).toBe(false);
    expect(ok({ signatureHeader: V.sig.replace("v1,", "v2,") })).toBe(false);
  });
  it("rejects a stale timestamp (replay window 5 min)", () => { expect(ok({ nowSec: 1728543028 + 301 })).toBe(false); });
});

describe("POST /webhooks/pine", () => {
  const env = { PINE_WEBHOOK_SECRET: V.secret };
  const sign = (id: string, ts: string, body: string) => "v1," + createHmac("sha256", Buffer.from(V.secret, "base64")).update(`${id}.${ts}.${body}`).digest("base64");
  const seed = (store: Store) => store.insertPayment({
    payment_id: "pay_W1", approval_id: "a", idempotency_key: "k", fingerprint: "f", quote_ref: "Q1", pay_url: "u", terms_hash: "h",
    amount_paise: 5, mode: "mock", status: "pending", p3p_receipt: null, pine_order_id: "order_W1", checkout_url: null,
    failure_code: null, issue_state: "none", issue_claimed_at: null, created_at: 1, updated_at: 1,
  });

  it("503 when no secret is configured", async () => {
    const app = buildServer({ config: testConfig() });
    const r = await app.inject({ method: "POST", url: "/webhooks/pine", payload: "{}", headers: { "content-type": "application/json" } });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("WEBHOOK_NOT_CONFIGURED");
  });
  it("401 on a bad signature and 200 on a good one; unknown payments are ignored", async () => {
    const clock = makeClock("2026-09-25T10:00:00Z");
    const store = new Store(":memory:");
    seed(store);
    const app = buildServer({ config: testConfig(env), store, now: clock.now });
    const body = JSON.stringify({ event_type: "ORDER_PROCESSED", data: { order_id: "order_UNKNOWN" } });
    const ts = String(Math.floor(clock.now() / 1000));
    const headers = { "content-type": "application/json", "webhook-id": "msg_1", "webhook-timestamp": ts };
    const bad = await app.inject({ method: "POST", url: "/webhooks/pine", payload: body, headers: { ...headers, "webhook-signature": "v1,AAAA" } });
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe("INVALID_SIGNATURE");
    const good = await app.inject({ method: "POST", url: "/webhooks/pine", payload: body, headers: { ...headers, "webhook-signature": sign("msg_1", ts, body) } });
    expect(good.statusCode).toBe(200);
    expect(good.json()).toEqual({ ok: true, matched: false });
  });
  it("a signed event for a known order refreshes that payment from Pine (mock debit SUCCESS)", async () => {
    const clock = makeClock("2026-09-25T10:00:00Z");
    const store = new Store(":memory:");
    seed(store);
    const app = buildServer({ config: testConfig(env), store, now: clock.now });
    const body = JSON.stringify({ event_type: "ORDER_PROCESSED", data: { order_id: "order_W1" } });
    const ts = String(Math.floor(clock.now() / 1000));
    const r = await app.inject({ method: "POST", url: "/webhooks/pine", payload: body, headers: { "content-type": "application/json", "webhook-id": "msg_2", "webhook-timestamp": ts, "webhook-signature": sign("msg_2", ts, body) } });
    expect(r.json()).toEqual({ ok: true, matched: true });
    expect(store.getPayment("pay_W1")?.status).toBe("succeeded");
  });
});
