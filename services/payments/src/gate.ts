import { createHmac, timingSafeEqual } from "node:crypto";

export interface GatePayload { approval_id: string; terms_hash: string; quote_ref: string; amount_paise: number; exp: number }
export type GateReason = "expired" | "bad_signature" | "malformed";
export type GateVerdict = { valid: true; payload: GatePayload } | { valid: false; reason: GateReason };

const bad = (reason: GateReason): GateVerdict => ({ valid: false, reason });
const nonEmpty = (x: unknown): x is string => typeof x === "string" && x.length > 0;

/** token = b64url(canonical_json(payload)) + "." + b64url(HMAC_SHA256(secret, b64url(canonical_json(payload)))); exp is Unix seconds. */
export function verifyGateToken(token: string, opts: { secret: string; nowS: number; ignoreExpiry?: boolean }): GateVerdict {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return bad("malformed");
  const [body, sig] = parts as [string, string];
  let p: any;
  try { p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return bad("malformed"); }
  const shaped = p && typeof p === "object" && nonEmpty(p.approval_id) && nonEmpty(p.terms_hash) && nonEmpty(p.quote_ref)
    && Number.isInteger(p.amount_paise) && p.amount_paise >= 0 && Number.isInteger(p.exp);
  if (!shaped) return bad("malformed");
  const presented = Buffer.from(sig, "base64url");
  if (presented.toString("base64url") !== sig) return bad("malformed");
  const expected = createHmac("sha256", opts.secret).update(body).digest();
  if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) return bad("bad_signature");
  if (!opts.ignoreExpiry && opts.nowS >= p.exp) return bad("expired");
  return { valid: true, payload: { approval_id: p.approval_id, terms_hash: p.terms_hash, quote_ref: p.quote_ref, amount_paise: p.amount_paise, exp: p.exp } };
}
