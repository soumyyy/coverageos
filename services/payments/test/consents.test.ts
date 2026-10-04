import { describe, it, expect } from "vitest";
import { buildServer } from "../src/server.js";
import { testConfig } from "./helpers/env.js";
import { makeClock } from "./helpers/clock.js";
import { fetchVia, strictAgent } from "./helpers/mock-agent.js";
import { TERMS_HASH } from "./helpers/fixtures.js";

const body = (over: object = {}) => ({
  approval_id: "apr_1", max_txn_paise: 2_450_000, terms_hash: TERMS_HASH,
  expires_at: "2026-09-26T10:00:00Z", return_url: "http://localhost:3000/pay/return", ...over,
});

describe("consents (mock)", () => {
  it("creates a pending consent with local terms binding, then auto-grants after 1 s", async () => {
    const clock = makeClock();
    const app = buildServer({ config: testConfig(), now: clock.now, sleep: clock.sleep });
    const r = await app.inject({ method: "POST", url: "/consents", payload: body() });
    expect(r.statusCode).toBe(201);
    const c = r.json();
    expect(c).toMatchObject({ status: "pending", terms_binding: "local" });
    expect(c.consent_id).toMatch(/^con_/);
    expect(c.consent_url).toContain("http");
    let g = await app.inject({ url: `/consents/${c.consent_id}` });
    expect(g.json()).toEqual({ consent_id: c.consent_id, status: "pending", terms_binding: "local" });
    clock.advance(1_000);
    g = await app.inject({ url: `/consents/${c.consent_id}` });
    expect(g.json().status).toBe("granted");
  });
  it("reports expired and 404s unknown ids", async () => {
    const clock = makeClock();
    const app = buildServer({ config: testConfig(), now: clock.now });
    const c = (await app.inject({ method: "POST", url: "/consents", payload: body({ expires_at: "2026-09-25T10:00:00.500Z" }) })).json();
    clock.advance(600);
    expect((await app.inject({ url: `/consents/${c.consent_id}` })).json().status).toBe("expired");
    expect((await app.inject({ url: "/consents/con_missing" })).statusCode).toBe(404);
  });
  it("validates the body (terms_hash format, integer paise, future expiry)", async () => {
    const app = buildServer({ config: testConfig() });
    for (const bad of [{ terms_hash: "abc" }, { max_txn_paise: 12.5 }, { max_txn_paise: 0 }, { expires_at: "2020-01-01T00:00:00Z" }]) {
      const r = await app.inject({ method: "POST", url: "/consents", payload: body(bad) });
      expect([400, 422]).toContain(r.statusCode);
      expect(r.json().error.code).toMatch(/INVALID_REQUEST|CONSENT_EXPIRES_IN_PAST/);
    }
  });
});

describe("consents (real Grantex via MockAgent)", () => {
  const env = {
    PINE_MODE: "fallback_checkout", PINE_CLIENT_ID: "id", PINE_CLIENT_SECRET: "sec", GRANTEX_API_KEY: "gx", GRANTEX_AGENT_ID: "ag_1",
    GRANTEX_REDIRECT_URI: "https://payments.example/grantex/callback",
  };
  function setup() {
    const agent = strictAgent();
    const pool = agent.get("https://api.grantex.dev");
    const sent: Record<string, any> = {};
    pool.intercept({ path: "/v1/authorize", method: "POST" }).reply((o) => { sent.authorize = JSON.parse(String(o.body)); return { statusCode: 201, data: { authRequestId: "req_1", consentUrl: "https://grantex.dev/consent?req=req_1" } }; });
    pool.intercept({ path: "/v1/token", method: "POST" }).reply((o) => { sent.token = JSON.parse(String(o.body)); return { statusCode: 200, data: { grantToken: "jwt.x.y", grantId: "grnt_9" } }; });
    pool.intercept({ path: "/v1/budget/allocate", method: "POST" }).reply((o) => { sent.budget = JSON.parse(String(o.body)); return { statusCode: 201, data: {} }; });
    const clock = makeClock();
    const app = buildServer({ config: testConfig(env), fetch: fetchVia(agent), now: clock.now });
    return { app, sent };
  }
  it("stays pending until the callback, then exchanges the code and allocates the cap as budget", async () => {
    const { app, sent } = setup();
    const c = (await app.inject({ method: "POST", url: "/consents", payload: body() })).json();
    expect(c.consent_url).toBe("https://grantex.dev/consent?req=req_1");
    expect(sent.authorize.scopes).toEqual(["mpp:payment:initiate", "mpp:payment:max_txn_paise:*"]);
    expect(sent.authorize.state.length).toBeGreaterThanOrEqual(32);
    expect((await app.inject({ url: `/consents/${c.consent_id}` })).json().status).toBe("pending");
    const cb = await app.inject({ url: `/grantex/callback?code=abc&state=${encodeURIComponent(sent.authorize.state)}` });
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe("http://localhost:3000/pay/return");
    expect(sent.token).toEqual({ code: "abc", agentId: "ag_1", redirectUri: env.GRANTEX_REDIRECT_URI });
    expect(sent.budget).toEqual({ grantId: "grnt_9", initialBudget: 2_450_000, currency: "INR" });
    expect((await app.inject({ url: `/consents/${c.consent_id}` })).json().status).toBe("granted");
  });
  it("callback with error=access_denied marks denied; unknown state is 404", async () => {
    const { app, sent } = setup();
    const c = (await app.inject({ method: "POST", url: "/consents", payload: body() })).json();
    expect((await app.inject({ url: "/grantex/callback?code=x&state=nope" })).statusCode).toBe(404);
    await app.inject({ url: `/grantex/callback?error=access_denied&state=${encodeURIComponent(sent.authorize.state)}` });
    expect((await app.inject({ url: `/consents/${c.consent_id}` })).json().status).toBe("denied");
  });
  it("manual exchange works when no HTTPS tunnel is available", async () => {
    const { app } = setup();
    const c = (await app.inject({ method: "POST", url: "/consents", payload: body() })).json();
    const r = await app.inject({ method: "POST", url: `/consents/${c.consent_id}/exchange`, payload: { code: "abc" } });
    expect(r.statusCode).toBe(200);
    expect(r.json().status).toBe("granted");
  });
  it("validates returned state against the exact consent before exchanging a manual callback", async () => {
    const { app, sent } = setup();
    const c = (await app.inject({ method: "POST", url: "/consents", payload: body() })).json();
    const invalid = await app.inject({ method: "POST", url: `/consents/${c.consent_id}/callback`, payload: { code: "abc", state: "x".repeat(64) } });
    expect(invalid.statusCode).toBe(404);
    expect(sent.token).toBeUndefined();
    const wrongConsent = await app.inject({ method: "POST", url: "/consents/con_wrong/callback", payload: { code: "abc", state: sent.authorize.state } });
    expect(wrongConsent.statusCode).toBe(409);
    expect(sent.token).toBeUndefined();
    const valid = await app.inject({ method: "POST", url: `/consents/${c.consent_id}/callback`, payload: { code: "abc", state: sent.authorize.state } });
    expect(valid.statusCode).toBe(200);
    expect(valid.json().status).toBe("granted");
    expect(sent.token.code).toBe("abc");
  });
});
