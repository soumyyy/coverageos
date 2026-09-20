import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { redact, saveEvidence } from "../src/evidence.js";

describe("evidence redaction", () => {
  it("strips secrets, masks phone-like fields and drops checkout URL queries, keeps ids", () => {
    const out = redact({
      payment_id: "pay_1", pine_order_id: "order_1", terms_hash: "sha256:abc", status: "succeeded",
      gate_token: "a.b", grant_token: "jwt", client_secret: "s", authorization: "Bearer x", GRANTEX_API_KEY: "k",
      mobile_number: "9000000000", checkout_url: "https://checkout.example/pay?token=SECRET&x=1",
      nested: { access_token: "t", vpa: "someone@bank", token_id: "tok_1" },
    }) as any;
    expect(out).toMatchObject({ payment_id: "pay_1", pine_order_id: "order_1", terms_hash: "sha256:abc", status: "succeeded" });
    for (const k of ["gate_token", "grant_token", "client_secret", "authorization", "GRANTEX_API_KEY"]) expect(out[k]).toBe("<redacted>");
    expect(out.mobile_number).toBe("******0000");
    expect(out.checkout_url).toBe("https://checkout.example/pay");
    expect(out.nested).toEqual({ access_token: "<redacted>", vpa: "********bank", token_id: "tok_1" });
    expect(JSON.stringify(out)).not.toMatch(/SECRET|9000000000/);
  });
  it("saveEvidence writes redacted JSON under the gitignored evidence dir", () => {
    const p = saveEvidence("unit-test-evidence", { grant_token: "jwt", ok: true });
    expect(p).toContain("/evidence/");
    const j = JSON.parse(readFileSync(p, "utf8"));
    expect(j).toMatchObject({ grant_token: "<redacted>", ok: true });
    expect(typeof j.recorded_at).toBe("string");
    rmSync(p);
    expect(existsSync(p)).toBe(false);
  });
});
