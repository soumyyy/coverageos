// Minimal insurer-sim P3P merchant route (S10 §5), shared by the local proof and the live sandbox run.
// POST /v1/quotes/:quote_ref/pay
//   1. X-CoverageOS-Terms-Hash must equal the stored quote hash -> else 409 TERMS_HASH_MISMATCH (before any challenge)
//   2. p3p-server-sdk decidePayment(): 402 challenge | verify credential + capture -> 200 + Payment-Receipt
import http from "node:http";
import { Amount, ChargeOptions, decidePayment } from "p3p-server-sdk";

// The challenge `resource` is inside the challenge HMAC (challenge.id), and challenge.id is sent to Pine on
// both /mpp/v1/token and /mpp/v1/debit, so this commits Pine's one-time token to these exact terms.
export const termsResource = (quote) => `/v1/quotes/${quote.quote_ref}/pay?terms_hash=${quote.terms_hash}`;
export const committedTermsHash = (challenge) =>
  new URL(challenge.request.resource, "http://x").searchParams.get("terms_hash");

/**
 * @param {{quote: {quote_ref: string, premium_paise: number, terms_hash: string},
 *          getConfig: () => import("p3p-server-sdk").PineLabsOnlineServerConfig,
 *          onDecision?: (d: any) => void, port?: number}} opts
 */
export async function startMerchant({ quote, getConfig, onDecision, port = 0 }) {
  const server = http.createServer(async (req, res) => {
    const m = req.url.match(/^\/v1\/quotes\/([^/]+)\/pay$/);
    if (req.method !== "POST" || !m || m[1] !== quote.quote_ref) {
      res.writeHead(404).end();
      return;
    }
    if (req.headers["x-coverageos-terms-hash"] !== quote.terms_hash) {
      res.writeHead(409, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "TERMS_HASH_MISMATCH" }));
      return;
    }
    try {
      const decision = await decidePayment({
        credentialHeader: req.headers["p3p-credential"],
        grantexTokenHeader: req.headers["x-grantex-token"],
        config: getConfig(),
        chargeOptions: new ChargeOptions(
          new Amount(quote.premium_paise, "INR"),
          termsResource(quote),
          "CoverageOS renewal premium",
          quote.quote_ref, // merchantOrderReference -> debit Idempotency-Key: at most one debit per quote
        ),
      });
      onDecision?.(decision);
      if (decision.action !== "proceed") {
        res.writeHead(decision.status, decision.headers);
        res.end(JSON.stringify(decision.problemDetails ?? {}));
        return;
      }
      res.writeHead(200, { "content-type": "application/json", ...decision.headers });
      res.end(JSON.stringify({
        issuance: { simulated_policy_ref: `SIM-${quote.quote_ref}`, premium_paise: quote.premium_paise },
      }));
    } catch (err) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "MERCHANT_ERROR", message: String(err?.message ?? err) }));
    }
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${server.address().port}/v1/quotes/${quote.quote_ref}/pay`,
    close: () => new Promise((r) => server.close(r)),
  };
}
