import { Store } from "../../src/store.js";
import { buildServer } from "../../src/server.js";
import { makeOutbound } from "../../src/http.js";
import { testConfig } from "./env.js";
import { makeClock } from "./clock.js";
import { strictAgent } from "./mock-agent.js";
import { mintGateToken } from "./token.js";
import { AMOUNT, QUOTE_REF, TERMS_HASH } from "./fixtures.js";

export const PINE = "https://pluraluat.v2.pinepg.in";
export const SIM = "http://insurer.test";

export interface FallbackState {
  orderStatus: string; errorCode: string | null; issueStatus: number; issueBody: object;
  tokenCalls: number; orders: any[]; orderGets: number; issues: any[];
}

export function makeFallbackHarness(o: { store?: Store } = {}) {
  const clock = makeClock();
  const agent = strictAgent();
  const st: FallbackState = { orderStatus: "CREATED", errorCode: null, issueStatus: 200, issueBody: { issuance: { simulated_policy_ref: "SIM-1" } }, tokenCalls: 0, orders: [], orderGets: 0, issues: [] };
  const pine = agent.get(PINE);
  pine.intercept({ path: "/api/auth/v1/token", method: "POST" })
    .reply(() => { st.tokenCalls += 1; return { statusCode: 200, data: { access_token: "t-not-real", expires_at: new Date(clock.now() + 3_600_000).toISOString() } }; }).persist();
  pine.intercept({ path: "/api/checkout/v1/orders", method: "POST" })
    .reply((o) => { st.orders.push(JSON.parse(String(o.body))); return { statusCode: 200, data: { token: "tok", order_id: "order_1", redirect_url: "https://checkout.example/?token=SECRET&x=1" } }; }).persist();
  pine.intercept({ path: "/api/pay/v1/orders/order_1", method: "GET" })
    .reply(() => { st.orderGets += 1; return { statusCode: 200, data: { data: { order_id: "order_1", status: st.orderStatus, payments: st.errorCode ? [{ error_detail: { code: st.errorCode } }] : [] } } }; }).persist();
  agent.get(SIM).intercept({ path: `/v1/quotes/${QUOTE_REF}/issue`, method: "POST" })
    .reply((o) => { st.issues.push(JSON.parse(String(o.body))); return { statusCode: st.issueStatus, data: st.issueBody }; }).persist();

  const env = {
    PINE_MODE: "fallback_checkout", PINE_CLIENT_ID: "id", PINE_CLIENT_SECRET: "sec", GRANTEX_API_KEY: "gx", GRANTEX_AGENT_ID: "ag_1",
    GRANTEX_REDIRECT_URI: "https://payments.example/grantex/callback", INSURER_SIM_URL: SIM,
  };
  const app = buildServer({ config: testConfig(env), fetch: makeOutbound(agent), now: clock.now, sleep: clock.sleep, ...(o.store ? { store: o.store } : {}) });
  const claims = () => ({ approval_id: "apr_1", terms_hash: TERMS_HASH, quote_ref: QUOTE_REF, amount_paise: AMOUNT, exp: Math.floor(clock.now() / 1000) + 120 });
  return {
    app, clock, st, agent,
    body: (o: object = {}) => ({ approval_id: "apr_1", gate_token: mintGateToken(claims()), quote_ref: QUOTE_REF, pay_url: `${SIM}/v1/quotes/${QUOTE_REF}/pay`, amount_paise: AMOUNT, terms_hash: TERMS_HASH, idempotency_key: "idem-1", ...o }),
    token: (o: object = {}, secret?: string) => mintGateToken({ ...claims(), ...o }, secret),
    exec: function (this: any, o: object = {}) { return app.inject({ method: "POST", url: "/payments/execute", payload: this.body(o) }); },
  };
}
