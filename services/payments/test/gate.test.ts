import { describe, it, expect } from "vitest";
import { verifyGateToken } from "../src/gate.js";
import { loadVectors } from "./helpers/vectors.js";
import { mintGateToken } from "./helpers/token.js";

const vectors = loadVectors();

describe("AT6 gate token verification matches the S06 (Python) vectors", () => {
  it("covers the 13 S06 cases including the expiry boundary", () => {
    expect(vectors).toHaveLength(13);
    const names = vectors.map((v) => v.name);
    for (const n of ["valid", "expired_at_boundary", "tampered_amount", "wrong_secret", "malformed_payload_not_json"]) expect(names).toContain(n);
  });
  for (const v of vectors) {
    it(`vector: ${v.name}`, () => {
      expect(verifyGateToken(v.token, { secret: v.verify_secret, nowS: v.now_s })).toEqual(v.expect);
    });
  }
});

describe("verifyGateToken edge cases", () => {
  const p = { approval_id: "apr_1", terms_hash: "sha256:" + "a".repeat(64), quote_ref: "Q1", amount_paise: 100, exp: 2_000 };
  it("accepts a TS-minted token until exp and rejects at exp", () => {
    const t = mintGateToken(p, "s");
    expect(verifyGateToken(t, { secret: "s", nowS: 1_999 })).toEqual({ valid: true, payload: p });
    expect(verifyGateToken(t, { secret: "s", nowS: 2_000 })).toEqual({ valid: false, reason: "expired" });
  });
  it("non-canonical signature and wrong field types are malformed", () => {
    expect(verifyGateToken(mintGateToken(p, "s") + "=", { secret: "s", nowS: 1 })).toEqual({ valid: false, reason: "malformed" });
    expect(verifyGateToken(mintGateToken({ ...p, amount_paise: 1.5 }, "s"), { secret: "s", nowS: 1 })).toEqual({ valid: false, reason: "malformed" });
  });
  it("never throws on garbage", () => {
    for (const t of ["", ".", "a.b", "....", "\u0000.\u0000"]) expect(verifyGateToken(t, { secret: "s", nowS: 1 }).valid).toBe(false);
  });
});
