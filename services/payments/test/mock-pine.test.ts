import { describe, it, expect } from "vitest";
import { createFakePine, routeToFake } from "../src/mock/pine.js";

const BASE = "https://pluraluat.v2.pinepg.in";

describe("FakePine", () => {
  it("serves auth, token and debit and records calls", async () => {
    const fp = createFakePine();
    const auth = await fp.fetch(`${BASE}/api/auth/v1/token`, { method: "POST", body: "{}" });
    expect((await auth.json()).access_token).toBeTruthy();
    const tok = await fp.fetch(`${BASE}/mpp/v1/token`, {
      method: "POST", body: JSON.stringify({ challenge_id: "ch_abcdefghijklmnop", payment_method: "OTM", payment_amount: { value: 5, currency: "INR" } }),
    });
    expect(tok.status).toBe(200);
    const deb = await fp.fetch(`${BASE}/mpp/v1/debit`, {
      method: "POST", body: JSON.stringify({ merchant_order_reference: "Q1", payment_amount: { value: 5, currency: "INR" }, payment_method: "OTM" }),
    });
    expect(deb.status).toBe(200);
    expect(fp.calls.map((c) => c.path)).toEqual(["/api/auth/v1/token", "/mpp/v1/token", "/mpp/v1/debit"]);
  });
  it("debitMode pending returns 202 and GET debit walks the status list", async () => {
    const fp = createFakePine();
    fp.debitMode = "pending";
    fp.debitStatuses = ["PENDING", "SUCCESS"];
    const deb = await fp.fetch(`${BASE}/mpp/v1/debit`, { method: "POST", body: JSON.stringify({ merchant_order_reference: "Q1", payment_amount: { value: 5, currency: "INR" } }) });
    expect(deb.status).toBe(202);
    const s1 = await (await fp.fetch(`${BASE}/mpp/v1/debit/Q1`)).json();
    const s2 = await (await fp.fetch(`${BASE}/mpp/v1/debit/Q1`)).json();
    const s3 = await (await fp.fetch(`${BASE}/mpp/v1/debit/Q1`)).json();
    expect([s1.status, s2.status, s3.status]).toEqual(["PENDING", "SUCCESS", "SUCCESS"]);
  });
  it("routeToFake sends only Pine URLs to the fake", async () => {
    const fp = createFakePine();
    let nextUrl = "";
    const next = (async (u: unknown) => { nextUrl = String(u); return new Response("ok"); }) as typeof fetch;
    const f = routeToFake(fp, next, BASE);
    await f(`${BASE}/api/auth/v1/token`, { method: "POST", body: "{}" });
    await f("http://127.0.0.1:1/x");
    expect(fp.calls).toHaveLength(1);
    expect(nextUrl).toBe("http://127.0.0.1:1/x");
  });
});
