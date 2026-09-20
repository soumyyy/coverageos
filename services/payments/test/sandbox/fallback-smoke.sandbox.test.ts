import { describe, it, expect } from "vitest";
import http from "node:http";
import { buildServer } from "../../src/server.js";
import { loadConfig } from "../../src/config.js";
import { saveEvidence } from "../../src/evidence.js";
import { mintGateToken } from "../helpers/token.js";
import { termsHash } from "@coverageos/contracts";

const RUN = process.env.RUN_SANDBOX === "1" && process.env.PINE_MODE === "fallback_checkout";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!RUN)("@sandbox fallback_checkout live smoke (manual, see RUNBOOK.md)", () => {
  it("consent -> no-op mandate -> execute -> customer pays at Pine checkout -> succeeded -> policy issued once", async () => {
    // Stand-in insurer-sim /issue (S10 owns the real one); records calls so we can assert exactly-once.
    const issues: unknown[] = [];
    const sim = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => { issues.push(JSON.parse(raw || "{}")); res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ issuance: { simulated_policy_ref: "SIM-SMOKE" } })); });
    });
    await new Promise<void>((r) => sim.listen(0, "127.0.0.1", r));
    const simOrigin = `http://127.0.0.1:${(sim.address() as { port: number }).port}`;

    const config = loadConfig({ ...process.env, INSURER_SIM_URL: simOrigin });
    const app = buildServer({ config });
    await app.listen({ port: config.port, host: "127.0.0.1" });
    const amount = Number(process.env.SMOKE_AMOUNT_PAISE ?? 2_450_000);
    const quoteRef = `Q-SMOKE-${Date.now()}`;
    const hash = termsHash({ smoke: quoteRef });
    const call = (method: string, url: string, body?: unknown) =>
      app.inject({ method: method as never, url, ...(body ? { payload: body as never } : {}) });

    try {
      const consent = (await call("POST", "/consents", {
        approval_id: "apr_SMOKE", max_txn_paise: amount, terms_hash: hash,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(), return_url: "http://localhost:3000/return",
      })).json();
      console.log(`\nApprove the consent in a browser (needs the principal's passkey):\n  ${consent.consent_url}\nThen finish with either the HTTPS callback, or:\n  curl -X POST http://127.0.0.1:${config.port}/consents/${consent.consent_id}/exchange -H 'content-type: application/json' -d '{"code":"<code from the address bar>"}'\n`);
      for (let i = 0; i < 150; i++) {
        if ((await call("GET", `/consents/${consent.consent_id}`)).json().status === "granted") break;
        await sleep(2_000);
      }
      expect((await call("GET", `/consents/${consent.consent_id}`)).json().status).toBe("granted");

      const mandate = (await call("POST", "/mandates", { approval_id: "apr_SMOKE", consent_id: consent.consent_id, amount_paise: amount })).json();
      expect(mandate).toEqual({ mandate_id: "checkout", rail: "CHECKOUT", status: "active" });

      const exp = Math.floor(Date.now() / 1000) + 120;
      const gate_token = mintGateToken({ approval_id: "apr_SMOKE", terms_hash: hash, quote_ref: quoteRef, amount_paise: amount, exp }, config.gateSecret);
      const exec = await call("POST", "/payments/execute", {
        approval_id: "apr_SMOKE", gate_token, quote_ref: quoteRef, pay_url: `${simOrigin}/v1/quotes/${quoteRef}/pay`,
        amount_paise: amount, terms_hash: hash, idempotency_key: `smoke-${quoteRef}`,
      });
      expect(exec.statusCode).toBe(202);
      const pending = exec.json();
      console.log(`\nOpen this checkout URL and pay with Pine's UAT test card (see RUNBOOK.md, never a real card):\n  ${pending.checkout_url}\n`);

      let receipt = pending;
      for (let i = 0; i < 90 && receipt.status === "pending"; i++) {
        await sleep(2_000);
        receipt = (await call("GET", `/payments/${pending.payment_id}`)).json();
      }
      const evidencePath = saveEvidence("fallback-checkout-receipt", { receipt, issue_calls: issues.length, mode: config.mode });
      console.log(`evidence -> ${evidencePath}`);
      expect(receipt).toMatchObject({ status: "succeeded", mode: "fallback_checkout", amount_paise: amount });
      expect(issues).toHaveLength(1);
    } finally {
      await app.close();
      await new Promise((r) => sim.close(r));
    }
  });
});
