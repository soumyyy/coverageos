import { afterAll, describe, expect, it } from "vitest";
import { P3PEnvironment, PaymentGateway, PaymentMethod } from "p3p-server-sdk";
import type { PineLabsOnlineServerConfig } from "p3p-server-sdk";
import { PineLabsOnlineClient, decodeReceipt } from "p3p-client-sdk";
import { createSandboxMerchant } from "../src/merchant/sandbox.js";
import { newQuote, testServer } from "./helpers.js";

const PINE = P3PEnvironment.SANDBOX;
const pineCalls: { path: string; body?: any; headers: Record<string, string> }[] = [];

// Stub for Pine's three endpoints; shapes inferred from the SDK parsers (UNVERIFIED until the live run).
async function fakePine(url: string, init?: RequestInit): Promise<Response> {
  const path = new URL(url).pathname;
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  pineCalls.push({ path, body, headers: Object.fromEntries(new Headers(init?.headers ?? {}).entries()) });
  const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
  if (path === "/api/auth/v1/token") return json({ access_token: "stub-access-token", expires_at: new Date(Date.now() + 3600e3).toISOString() });
  if (path === "/mpp/v1/token") {
    return json({ payment_token: `ptok_${body.challenge_id.slice(3, 15)}`, payment_method: body.payment_method,
      payment_method_reference_id: "otm_stub_mandate", challenge_id: body.challenge_id, payment_amount: body.payment_amount });
  }
  if (path === "/mpp/v1/debit") {
    return json({ status: "SUCCESS", capture_id: "cap_stub_1", order_id: "v1-stub-order-1",
      merchant_order_reference: body.merchant_order_reference, amount: body.payment_amount,
      settled_at: new Date().toISOString(), payment_method: body.payment_method });
  }
  return new Response("{}", { status: 404 });
}
const routedFetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return url.startsWith(PINE) ? fakePine(url, init) : fetch(input, init);
}) as typeof fetch;

const stubConfig = (): PineLabsOnlineServerConfig => ({
  clientId: "placeholder-client-id", clientSecret: "placeholder-client-secret-not-real",
  env: PINE, realm: PINE, paymentGateway: PaymentGateway.PineLabsOnline,
  availablePaymentMethods: [PaymentMethod.OTM], maxRetries: 0, fetch: routedFetch,
});

const app = testServer({ merchantMode: "sandbox" }, { merchant: createSandboxMerchant(stubConfig) });
afterAll(async () => { await app.close(); });

async function listen(): Promise<string> {
  await app.listen({ port: 0, host: "127.0.0.1" });
  const addr = app.server.address();
  if (addr === null || typeof addr === "string") throw new Error("no address");
  return `http://127.0.0.1:${addr.port}`;
}

describe("P3P merchant route (sandbox mode, Pine stubbed)", () => {
  it("full SDK cycle: 402, token, credential, debit, 200 with Payment-Receipt and an issuance", async () => {
    const ft = await newQuote(app);
    const base = await listen();
    const client = PineLabsOnlineClient.create({
      clientId: "placeholder-client-id", clientSecret: "placeholder-client-secret-not-real",
      env: PINE, maxRetries: 0, fetch: routedFetch,
    });
    // "9999999999" is the placeholder mobile from the spike proof; it is never sent anywhere real.
    const ctx = { mobileNumber: "9999999999", paymentMethod: PaymentMethod.OTM };
    const before = pineCalls.length;
    const res = await client.post(`${base}/v1/quotes/${ft.quote_ref}/pay`, { headers: { "X-CoverageOS-Terms-Hash": ft.terms_hash } }, ctx);
    expect(res.status).toBe(200);
    const receipt = decodeReceipt(res.headers.get("payment-receipt")!);
    expect(receipt?.settlement.amount).toBe("52000.00");
    const calls = pineCalls.slice(before);
    expect(calls.map((c) => c.path)).toEqual(["/api/auth/v1/token", "/mpp/v1/token", "/api/auth/v1/token", "/mpp/v1/debit"]);
    const debit = calls.find((c) => c.path === "/mpp/v1/debit")!;
    expect(debit.body.payment_amount.value).toBe(5_200_000);
    expect(debit.headers["idempotency-key"]).toBe(ft.quote_ref);
    const issued = await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` });
    expect(issued.statusCode).toBe(200);
    expect(issued.json().payment_ref).toBe(receipt?.reference);
    expect(issued.json().issuance.premium_paise).toBe(5_200_000);
  });

  it("a wrong terms hash is refused with 409 before any Pine call", async () => {
    const ft = await newQuote(app);
    const before = pineCalls.length;
    const res = await app.inject({ method: "POST", url: `/v1/quotes/${ft.quote_ref}/pay`, headers: { "x-coverageos-terms-hash": "sha256:" + "1".repeat(64) } });
    expect([res.statusCode, res.json().error.code]).toEqual([409, "TERMS_HASH_MISMATCH"]);
    expect(pineCalls.length).toBe(before);
  });
});

describe("sandbox mode without Pine credentials", () => {
  it("answers 503 MERCHANT_NOT_CONFIGURED after the terms check, without loading Pine", async () => {
    const bare = testServer({ merchantMode: "sandbox", pine: { grantexBaseUrl: "https://api.grantex.dev" } });
    const ft = await newQuote(bare);
    const res = await bare.inject({ method: "POST", url: `/v1/quotes/${ft.quote_ref}/pay`, headers: { "x-coverageos-terms-hash": ft.terms_hash } });
    expect([res.statusCode, res.json().error.code]).toEqual([503, "MERCHANT_NOT_CONFIGURED"]);
  });
});
