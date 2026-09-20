import { describe, it, expect, afterEach } from "vitest";
import { makeHarness, type Harness } from "./helpers/app.js";
import { readyApproval } from "./helpers/flow.js";

let h: Harness;
afterEach(async () => { await h.close(); });
const exec = () => h.app.inject({ method: "POST", url: "/payments/execute", payload: h.execBody() });
const debitPosts = () => h.fake.calls.filter((c) => c.method === "POST" && c.path === "/mpp/v1/debit").length;

describe("debit polling", () => {
  it("202 from the merchant is polled by idempotency key until SUCCESS, without a second debit", async () => {
    h = await makeHarness();
    h.fake.debitMode = "pending";
    h.fake.debitStatuses = ["PENDING", "PENDING", "SUCCESS"];
    await readyApproval(h.app, h.clock, "apr_1");
    const start = h.clock.now();
    const r = await exec();
    expect(r.statusCode).toBe(200);
    expect(r.json().status).toBe("succeeded");
    expect(h.clock.now() - start).toBeGreaterThanOrEqual(1_000);
    expect(debitPosts()).toBe(1);
    expect(h.fake.calls.some((c) => c.method === "GET" && c.path === "/mpp/v1/debit/Q-DEMO-1")).toBe(true);
  });
  it("FAILED debit gives a failed receipt with DEBIT_FAILED", async () => {
    h = await makeHarness();
    h.fake.debitMode = "pending";
    h.fake.debitStatuses = ["FAILED"];
    await readyApproval(h.app, h.clock, "apr_1");
    const r = await exec();
    expect(r.json()).toMatchObject({ status: "failed", failure_code: "DEBIT_FAILED" });
  });
  it("still pending after 30 s returns 202 pending; GET /payments/:id later reconciles", async () => {
    h = await makeHarness();
    h.fake.debitMode = "pending";
    h.fake.debitStatuses = ["PENDING"];
    await readyApproval(h.app, h.clock, "apr_1");
    const start = h.clock.now();
    const r = await exec();
    expect(r.statusCode).toBe(202);
    expect(r.json().status).toBe("pending");
    expect(h.clock.now() - start).toBeGreaterThanOrEqual(30_000);
    const id = r.json().payment_id;
    expect((await h.app.inject({ url: `/payments/${id}` })).json().status).toBe("pending");
    h.fake.debitStatuses = ["SUCCESS"];
    const g = await h.app.inject({ url: `/payments/${id}` });
    expect(g.statusCode).toBe(200);
    expect(g.json().status).toBe("succeeded");
    expect(debitPosts()).toBe(1);
  });
  it("GET unknown payment is 404 PAYMENT_NOT_FOUND", async () => {
    h = await makeHarness();
    const g = await h.app.inject({ url: "/payments/pay_missing" });
    expect(g.statusCode).toBe(404);
    expect(g.json().error.code).toBe("PAYMENT_NOT_FOUND");
  });
});
