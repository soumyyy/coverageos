import { describe, it, expect, afterEach } from "vitest";
import { makeHarness, type Harness } from "./helpers/app.js";
import { readyApproval } from "./helpers/flow.js";
import { AMOUNT, OTHER_HASH } from "./helpers/fixtures.js";

let h: Harness;
afterEach(async () => { await h.close(); });
const exec = (body: object) => h.app.inject({ method: "POST", url: "/payments/execute", payload: body });

function tamper(token: string): string {
  const [body, sig] = token.split(".") as [string, string];
  const p = JSON.parse(Buffer.from(body, "base64url").toString());
  p.amount_paise = 1;
  return Buffer.from(JSON.stringify(p)).toString("base64url") + "." + sig;
}

describe("AT2: an invalid gate token causes 403 and NO outbound request", () => {
  it("positive control: a valid token does reach the merchant origin (so the spy works)", async () => {
    h = await makeHarness({ spy: true });
    await readyApproval(h.app, h.clock, "apr_1");
    await exec(h.execBody());
    expect(h.insurerSpy!.count()).toBe(1);
  });
  const bad: [string, (h: Harness) => string][] = [
    ["tampered payload", (x) => tamper(x.token())],
    ["expired", (x) => x.token({ exp: Math.floor(x.clock.now() / 1000) - 1 })],
    ["wrong secret", (x) => x.token({}, "some-other-secret")],
    ["malformed", () => "garbage"],
  ];
  for (const [name, make] of bad) {
    it(`${name}: 403 GATE_TOKEN_INVALID, zero requests to the merchant, Pine or the network`, async () => {
      h = await makeHarness({ spy: true });
      await readyApproval(h.app, h.clock, "apr_1");
      const before = h.fake.calls.length;
      const r = await exec(h.execBody({ gate_token: make(h) }));
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe("GATE_TOKEN_INVALID");
      expect(h.insurerSpy!.count()).toBe(0);
      expect(h.fake.calls.length).toBe(before);
    });
  }
});

describe("AT3: body must equal the token", () => {
  for (const [field, value] of [["amount_paise", AMOUNT + 1], ["terms_hash", OTHER_HASH], ["quote_ref", "Q-OTHER"], ["approval_id", "apr_2"]] as const) {
    it(`${field} differing from the token gives 403 and no outbound`, async () => {
      h = await makeHarness({ spy: true });
      await readyApproval(h.app, h.clock, "apr_1");
      const r = await exec(h.execBody({ [field]: value }));
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe("GATE_TOKEN_INVALID");
      expect(h.insurerSpy!.count()).toBe(0);
      expect(h.fake.calls).toHaveLength(0);
    });
  }
});
