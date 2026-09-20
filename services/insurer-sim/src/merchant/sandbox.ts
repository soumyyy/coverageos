import { Amount, ChargeOptions, P3PEnvironment, PaymentGateway, PaymentMethod, decidePayment } from "p3p-server-sdk";
import type { PineLabsOnlineServerConfig } from "p3p-server-sdk";
import type { PineEnv } from "../config.js";
import { SimError } from "../errors.js";
import { assertPineConfigured, decodeB64Json, termsResource } from "./common.js";
import type { MerchantEngine } from "./types.js";

/** Real Pine UAT config. Grantex enforcement is switched on only when a Grantex key and agent are configured. */
export function sandboxServerConfig(pine: PineEnv): PineLabsOnlineServerConfig {
  assertPineConfigured(pine);
  const env = P3PEnvironment.SANDBOX;
  return {
    clientId: pine.clientId,
    clientSecret: pine.clientSecret,
    ...(pine.merchantId ? { merchantId: pine.merchantId } : {}),
    env,
    realm: env,
    paymentGateway: PaymentGateway.PineLabsOnline,
    availablePaymentMethods: [PaymentMethod.OTM],
    ...(pine.grantexApiKey && pine.grantexAgentId ? {
      grantex: {
        enforceGrant: true,
        agentId: `did:grantex:${pine.grantexAgentId}`,
        requiredScopes: ["mpp:payment:initiate"],
        hosted: { apiKey: pine.grantexApiKey, baseUrl: pine.grantexBaseUrl },
      },
    } : {}),
  };
}

export function createSandboxMerchant(getConfig: () => PineLabsOnlineServerConfig): MerchantEngine {
  return {
    mode: "sandbox",
    async decide(q, h) {
      const decision = await decidePayment({
        credentialHeader: h.credential,
        grantexTokenHeader: h.grantexToken,
        config: getConfig(),
        chargeOptions: new ChargeOptions(
          new Amount(q.premium_paise, "INR"),
          termsResource(q),
          "CoverageOS renewal premium",
          q.quote_ref, // merchantOrderReference: debit Idempotency-Key, at most one debit per quote
        ),
      });
      if (decision.action !== "proceed") {
        return { kind: "respond", status: decision.status, headers: decision.headers, body: decision.problemDetails ?? {} };
      }
      const header = decision.receiptHeader;
      if (!header) throw new SimError(502, "MERCHANT_ERROR", "Pine reported success without a Payment-Receipt");
      const receipt = decodeB64Json(header.slice("Payment ".length)) as { reference?: string };
      if (!receipt.reference) throw new SimError(502, "MERCHANT_ERROR", "Payment-Receipt carries no reference");
      return { kind: "paid", receiptHeader: header, paymentRef: receipt.reference };
    },
  };
}
