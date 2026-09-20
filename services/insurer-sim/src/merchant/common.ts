import type { PineEnv } from "../config.js";
import { SimError } from "../errors.js";
import type { MerchantQuote } from "./types.js";

export const termsResource = (q: MerchantQuote): string => `/v1/quotes/${q.quote_ref}/pay?terms_hash=${q.terms_hash}`;

export const committedTermsHash = (challenge: { request: { resource: string } }): string | null =>
  new URL(challenge.request.resource, "http://x").searchParams.get("terms_hash");

export const b64urlJson = (v: unknown): string => Buffer.from(JSON.stringify(v), "utf8").toString("base64url");

export function decodeB64Json(s: string): unknown {
  return JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
}

export const majorUnits = (paise: number): string => (paise / 100).toFixed(2);

/** Cheap credential check that needs no SDK, so an unconfigured sandbox never loads it. */
export function assertPineConfigured(pine: PineEnv): asserts pine is PineEnv & { clientId: string; clientSecret: string } {
  if (!pine.clientId || !pine.clientSecret) {
    throw new SimError(503, "MERCHANT_NOT_CONFIGURED", "sandbox merchant mode needs PINE_CLIENT_ID and PINE_CLIENT_SECRET");
  }
}
