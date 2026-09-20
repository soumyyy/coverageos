import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { b64urlJson, decodeB64Json, majorUnits, termsResource } from "./common.js";
import type { MerchantEngine, MerchantOutcome, MerchantQuote } from "./types.js";

const REALM = "insurer-sim-mock";
const EXPIRY_SECONDS = 300;
const METHODS = ["OTM"];

const challengeId = (secret: string, realm: string, intent: string, requestB64: string, expires: string): string =>
  "ch_" + createHmac("sha256", `p3p-challenge-v1:${secret}`).update(`${realm}|${intent}|${requestB64}|${expires}`).digest("hex");

interface Challenge { id: string; realm: string; intent: string; request: { amount: string; currency: string; resource: string; availablePaymentMethods: string[] }; expires: string }
interface Credential { challenge: Challenge; source?: string; payload?: { type?: string; token?: string; payment_method?: string } }

export function createMockMerchant(secret: string, now: () => Date): MerchantEngine {
  function challengeResponse(q: MerchantQuote, detail?: string): MerchantOutcome {
    const request = {
      scheme: "exact", amount: majorUnits(q.premium_paise), currency: "INR",
      resource: termsResource(q), availablePaymentMethods: METHODS,
    };
    const expires = new Date(now().getTime() + EXPIRY_SECONDS * 1000).toISOString();
    const id = challengeId(secret, REALM, "charge", b64urlJson(request), expires);
    const challenge = { id, realm: REALM, intent: "charge", request, expires };
    return {
      kind: "respond", status: 402,
      headers: { "www-authenticate": `Payment ${b64urlJson(challenge)}`, "content-type": "application/problem+json" },
      body: {
        type: `${REALM}/errors/payment-required`, title: "Payment Required", status: 402,
        detail: detail ?? `This resource requires payment of ${request.amount} INR`, challengeId: id,
      },
    };
  }

  /** Returns a reason string when the credential is not acceptable, else null. */
  function verify(q: MerchantQuote, cred: Credential): string | null {
    const c = cred.challenge;
    if (!c?.request) return "credential has no challenge";
    const expected = challengeId(secret, c.realm, c.intent, b64urlJson(c.request), c.expires);
    const a = Buffer.from(expected), b = Buffer.from(String(c.id));
    if (a.length !== b.length || !timingSafeEqual(a, b)) return "challenge signature does not match";
    if (Date.parse(c.expires) <= now().getTime()) return "challenge expired";
    if (c.request.resource !== termsResource(q)) return "challenge resource is not this quote and terms";
    if (c.request.amount !== majorUnits(q.premium_paise)) return "challenge amount is not the quote premium";
    const p = cred.payload;
    if (p?.type !== "token" || !p.token) return "credential carries no payment token";
    if (!p.payment_method || !c.request.availablePaymentMethods.includes(p.payment_method)) return "payment method not accepted";
    return null;
  }

  return {
    mode: "mock",
    async decide(q, h) {
      if (!h.credential) return challengeResponse(q);
      let cred: Credential;
      try {
        if (!h.credential.startsWith("Payment ")) throw new Error("bad prefix");
        cred = decodeB64Json(h.credential.slice("Payment ".length)) as Credential;
      } catch {
        return challengeResponse(q, "invalid credential: not a Payment credential");
      }
      const reason = verify(q, cred);
      if (reason) return challengeResponse(q, `invalid credential: ${reason}`);
      const tag = createHash("sha256").update(q.quote_ref).digest("hex").slice(0, 12);
      const reference = `mock_cap_${tag}`;
      const receipt = {
        status: "success", timestamp: now().toISOString(), reference, challengeId: cred.challenge.id,
        orderId: `mock-order-${tag}`, merchantOrderReference: q.quote_ref,
        settlement: { amount: majorUnits(q.premium_paise), currency: "INR" },
        paymentGateway: "PINE LABS ONLINE (mock)", paymentMethod: cred.payload?.payment_method ?? "OTM",
      };
      return { kind: "paid", receiptHeader: `Payment ${b64urlJson(receipt)}`, paymentRef: reference };
    },
  };
}
