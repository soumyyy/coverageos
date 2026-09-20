import http from "node:http";
import { Amount, ChargeOptions, PaymentGateway, PaymentMethod, decidePayment } from "p3p-server-sdk";
import type { Fetch } from "../../src/http.js";
import { PINE_UAT_BASE } from "../../src/config.js";

export interface TestQuote { quote_ref: string; premium_paise: number; terms_hash: string }

export async function startTestMerchant(opts: { quote: TestQuote; pineFetch: Fetch }) {
  const { quote } = opts;
  const state = { hits: 0, decisions: [] as string[] };
  const config: any = {
    clientId: "mock-client-id", clientSecret: "mock-client-secret", env: PINE_UAT_BASE, realm: PINE_UAT_BASE,
    paymentGateway: PaymentGateway.PineLabsOnline, availablePaymentMethods: [PaymentMethod.OTM], maxRetries: 0, fetch: opts.pineFetch,
  };
  const server = http.createServer(async (req, res) => {
    state.hits += 1;
    const m = req.url?.match(/^\/v1\/quotes\/([^/]+)\/pay$/);
    if (req.method !== "POST" || !m || m[1] !== quote.quote_ref) { res.writeHead(404).end(); return; }
    if (req.headers["x-coverageos-terms-hash"] !== quote.terms_hash) {
      res.writeHead(409, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "TERMS_HASH_MISMATCH" }));
      return;
    }
    try {
      const decision: any = await decidePayment({
        credentialHeader: req.headers["p3p-credential"] as string | undefined,
        grantexTokenHeader: req.headers["x-grantex-token"] as string | undefined,
        config,
        chargeOptions: new ChargeOptions(
          new Amount(quote.premium_paise, "INR"),
          `/v1/quotes/${quote.quote_ref}/pay?terms_hash=${quote.terms_hash}`,
          "CoverageOS renewal premium",
          quote.quote_ref,
        ),
      });
      state.decisions.push(decision.action);
      if (decision.action !== "proceed") { res.writeHead(decision.status, decision.headers); res.end(JSON.stringify(decision.problemDetails ?? {})); return; }
      res.writeHead(200, { "content-type": "application/json", ...decision.headers });
      res.end(JSON.stringify({ issuance: { simulated_policy_ref: `SIM-${quote.quote_ref}`, premium_paise: quote.premium_paise } }));
    } catch (err) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "MERCHANT_ERROR" }));
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { origin, payUrl: `${origin}/v1/quotes/${quote.quote_ref}/pay`, state, close: () => new Promise<void>((r) => server.close(() => r())) };
}
