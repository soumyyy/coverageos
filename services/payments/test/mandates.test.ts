import { describe, it, expect } from "vitest";
import { buildServer } from "../src/server.js";
import { testConfig } from "./helpers/env.js";
import { makeClock } from "./helpers/clock.js";
import { createConsent } from "./helpers/flow.js";
import { AMOUNT } from "./helpers/fixtures.js";

function setup(env: Record<string, string> = {}) {
  const clock = makeClock();
  return { clock, app: buildServer({ config: testConfig(env), now: clock.now, sleep: clock.sleep }) };
}
const post = (app: ReturnType<typeof setup>["app"], payload: object) => app.inject({ method: "POST", url: "/mandates", payload });

describe("mandates (mock)", () => {
  it("creates a pending OTM mandate that goes active after 2 s", async () => {
    const { app, clock } = setup();
    const c = await createConsent(app, "apr_1");
    clock.advance(1_000);
    const r = await post(app, { approval_id: "apr_1", consent_id: c.consent_id, amount_paise: AMOUNT });
    expect(r.statusCode).toBe(201);
    const m = r.json();
    expect(m).toMatchObject({ rail: "UPI_OTM", status: "pending" });
    expect(m.mandate_id).toMatch(/^mnd_/);
    expect(typeof m.deep_link).toBe("string");
    expect(typeof m.qr_png_base64).toBe("string");
    expect((await app.inject({ url: `/mandates/${m.mandate_id}` })).json()).toEqual({ mandate_id: m.mandate_id, status: "pending", amount_paise: AMOUNT });
    clock.advance(2_000);
    expect((await app.inject({ url: `/mandates/${m.mandate_id}` })).json().status).toBe("active");
  });
  it("AT5: amount over the rail cap is 422 AMOUNT_EXCEEDS_RAIL_CAP", async () => {
    const { app } = setup();
    const c = await createConsent(app, "apr_1", { max_txn_paise: 20_000_000 });
    const r = await post(app, { approval_id: "apr_1", consent_id: c.consent_id, amount_paise: 10_000_001 });
    expect(r.statusCode).toBe(422);
    expect(r.json().error.code).toBe("AMOUNT_EXCEEDS_RAIL_CAP");
    const ok = await (async () => { const { app: a2, clock } = setup(); const c2 = await createConsent(a2, "apr_2", { max_txn_paise: 10_000_000 }); clock.advance(1_000); return post(a2, { approval_id: "apr_2", consent_id: c2.consent_id, amount_paise: 10_000_000 }); })();
    expect(ok.statusCode).toBe(201);
  });
  it("rejects an ungranted consent, a foreign consent and an amount above the consent cap", async () => {
    const { app, clock } = setup();
    const c = await createConsent(app, "apr_1");
    expect((await post(app, { approval_id: "apr_1", consent_id: c.consent_id, amount_paise: AMOUNT })).json().error.code).toBe("CONSENT_NOT_GRANTED");
    clock.advance(1_000);
    expect((await post(app, { approval_id: "apr_OTHER", consent_id: c.consent_id, amount_paise: AMOUNT })).json().error.code).toBe("CONSENT_APPROVAL_MISMATCH");
    expect((await post(app, { approval_id: "apr_1", consent_id: c.consent_id, amount_paise: AMOUNT + 1 })).json().error.code).toBe("AMOUNT_EXCEEDS_CONSENT");
    expect((await post(app, { approval_id: "apr_1", consent_id: "con_missing", amount_paise: 1 })).statusCode).toBe(404);
  });
});

describe("mandates (fallback_checkout)", () => {
  const env = {
    PINE_MODE: "fallback_checkout", PINE_CLIENT_ID: "id", PINE_CLIENT_SECRET: "sec", GRANTEX_API_KEY: "gx", GRANTEX_AGENT_ID: "ag_1",
    GRANTEX_REDIRECT_URI: "https://payments.example/grantex/callback",
  };
  it("F7: POST /mandates is a no-op returning the CHECKOUT rail, and the cap still applies", async () => {
    // Consent is seeded straight into the store so no Grantex call is needed.
    const { Store } = await import("../src/store.js");
    const store = new Store(":memory:");
    const clock = makeClock();
    store.insertConsent({
      consent_id: "con_1", approval_id: "apr_1", terms_hash: "h", max_txn_paise: 20_000_000, expires_at: "2026-09-26T10:00:00Z",
      return_url: "http://r", status: "granted", terms_binding: "local", provider_ref: "r", state: "s", grant_id: "g", grant_token: "t", created_at: 1,
    });
    const app = buildServer({ config: testConfig(env), store, now: clock.now });
    const r = await post(app, { approval_id: "apr_1", consent_id: "con_1", amount_paise: AMOUNT });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ mandate_id: "checkout", rail: "CHECKOUT", status: "active" });
    expect((await app.inject({ url: "/mandates/checkout" })).json()).toEqual({ mandate_id: "checkout", status: "active", amount_paise: null });
    const over = await post(app, { approval_id: "apr_1", consent_id: "con_1", amount_paise: 10_000_001 });
    expect(over.json().error.code).toBe("AMOUNT_EXCEEDS_RAIL_CAP");
  });
});
