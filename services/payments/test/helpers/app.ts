import type { FastifyInstance } from "fastify";
import type { MockAgent } from "undici";
import { buildServer } from "../../src/server.js";
import { makeOutbound } from "../../src/http.js";
import { createFakePine, type FakePine } from "../../src/mock/pine.js";
import { testConfig } from "./env.js";
import { makeClock } from "./clock.js";
import { startTestMerchant } from "./merchant.js";
import { strictAgent, spyOrigin } from "./mock-agent.js";
import { mintGateToken } from "./token.js";
import { AMOUNT, OTHER_HASH, QUOTE_REF, TERMS_HASH } from "./fixtures.js";

export interface Harness {
  app: FastifyInstance; clock: ReturnType<typeof makeClock>; fake: FakePine; payUrl: string;
  merchantHits: () => number; insurerSpy?: { count: () => number }; agent: MockAgent; close: () => Promise<void>;
  execBody: (o?: Partial<Record<string, unknown>>) => Record<string, unknown>;
  token: (over?: object, secret?: string) => string;
}

/** spy=true: pay_url points at http://insurer.test, a MockAgent origin that only counts requests (no real merchant). */
export async function makeHarness(o: { spy?: boolean; merchantTermsHash?: string } = {}): Promise<Harness> {
  const fake = createFakePine();
  const clock = makeClock();
  const agent = strictAgent();
  let merchant: Awaited<ReturnType<typeof startTestMerchant>> | undefined;
  let origin = "http://insurer.test";
  let insurerSpy: { count: () => number } | undefined;
  if (o.spy) {
    insurerSpy = spyOrigin(agent, origin);
  } else {
    merchant = await startTestMerchant({ quote: { quote_ref: QUOTE_REF, premium_paise: AMOUNT, terms_hash: o.merchantTermsHash ?? TERMS_HASH }, pineFetch: fake.fetch });
    origin = merchant.origin;
    agent.enableNetConnect(/^127\.0\.0\.1/);
  }
  const app = buildServer({ config: testConfig({ INSURER_SIM_URL: origin }), fetch: makeOutbound(agent), fake, now: clock.now, sleep: clock.sleep });
  const payUrl = `${origin}/v1/quotes/${QUOTE_REF}/pay`;
  const claims = () => ({ approval_id: "apr_1", terms_hash: TERMS_HASH, quote_ref: QUOTE_REF, amount_paise: AMOUNT, exp: Math.floor(clock.now() / 1000) + 120 });
  return {
    app, clock, fake, payUrl, agent, insurerSpy, merchantHits: () => merchant?.state.hits ?? 0,
    close: async () => { await merchant?.close(); await agent.close(); },
    token: (over = {}, secret?) => mintGateToken({ ...claims(), ...over }, secret),
    execBody(over = {}) {
      return { approval_id: "apr_1", gate_token: mintGateToken(claims()), quote_ref: QUOTE_REF, pay_url: payUrl, amount_paise: AMOUNT, terms_hash: TERMS_HASH, idempotency_key: "idem-1", ...over };
    },
  };
}
export { OTHER_HASH };
