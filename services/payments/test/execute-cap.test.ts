import { describe, it, expect } from "vitest";
import { buildServer } from "../src/server.js";
import { createFakePine } from "../src/mock/pine.js";
import { testConfig } from "./helpers/env.js";
import { makeClock } from "./helpers/clock.js";
import { mintGateToken } from "./helpers/token.js";
import { QUOTE_REF, TERMS_HASH } from "./helpers/fixtures.js";
import { RAIL_CAP_PAISE } from "../src/config.js";

const SIM = "http://insurer.test";
const OVER = RAIL_CAP_PAISE + 1; // 10,000,001 paise
const gx = { GRANTEX_API_KEY: "gx", GRANTEX_AGENT_ID: "ag_1", GRANTEX_REDIRECT_URI: "https://payments.example/grantex/callback" };
const pine = { PINE_CLIENT_ID: "id", PINE_CLIENT_SECRET: "sec" };
const modes: [string, Record<string, string>][] = [
  ["mock", { PINE_MODE: "mock" }],
  ["fallback_checkout", { PINE_MODE: "fallback_checkout", ...pine, ...gx }],
  ["sandbox", { PINE_MODE: "sandbox", ...pine, ...gx, PINE_MERCHANT_ID: "m1", PINE_TEST_MOBILE: "9000000000" }],
];

function setup(env: Record<string, string>) {
  const clock = makeClock();
  const outbound: string[] = [];
  const fetch = (async (u: unknown) => { outbound.push(String(u)); throw new Error("no outbound call expected"); }) as unknown as typeof globalThis.fetch;
  const fake = createFakePine();
  const app = buildServer({ config: testConfig({ INSURER_SIM_URL: SIM, ...env }), fetch, now: clock.now, sleep: clock.sleep, ...(env.PINE_MODE === "mock" ? { fake } : {}) });
  const claims = (amount: number) => ({ approval_id: "apr_1", terms_hash: TERMS_HASH, quote_ref: QUOTE_REF, amount_paise: amount, exp: Math.floor(clock.now() / 1000) + 120 });
  const body = (amount: number, token = mintGateToken(claims(amount))) => ({
    approval_id: "apr_1", gate_token: token, quote_ref: QUOTE_REF, pay_url: `${SIM}/v1/quotes/${QUOTE_REF}/pay`,
    amount_paise: amount, terms_hash: TERMS_HASH, idempotency_key: "idem-cap",
  });
  return { app, outbound, fake, body, claims, clock };
}
const exec = (app: ReturnType<typeof setup>["app"], payload: object) => app.inject({ method: "POST", url: "/payments/execute", payload });

describe("POST /payments/execute enforces the rail cap in every mode", () => {
  for (const [name, env] of modes) {
    it(`${name}: ${OVER} paise with a valid token is 422 AMOUNT_EXCEEDS_RAIL_CAP and nothing goes out`, async () => {
      const s = setup(env);
      const r = await exec(s.app, s.body(OVER));
      expect(r.statusCode).toBe(422);
      expect(r.json().error.code).toBe("AMOUNT_EXCEEDS_RAIL_CAP");
      expect(s.outbound).toEqual([]);
      expect(s.fake?.calls ?? []).toHaveLength(0);
    });
    it(`${name}: over the cap with a bad token is 403 (the gate runs first), nothing goes out`, async () => {
      const s = setup(env);
      const r = await exec(s.app, s.body(OVER, mintGateToken(s.claims(OVER), "some-other-secret")));
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe("GATE_TOKEN_INVALID");
      expect(s.outbound).toEqual([]);
      expect(s.fake?.calls ?? []).toHaveLength(0);
    });
  }
});
