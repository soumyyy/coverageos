import { describe, it, expect } from "vitest";
import { buildServer } from "../../src/server.js";
import { loadConfig } from "../../src/config.js";
import { saveEvidence } from "../../src/evidence.js";
import { mintGateToken } from "../helpers/token.js";

const RUN = process.env.RUN_SANDBOX === "1" && process.env.PINE_MODE === "sandbox";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// NOT BLOCKING: OTM approval currently returns a Pine-side 500 (spike §5.0). The test records how far it got and skips the pay step.
describe.skipIf(!RUN)("@sandbox OTM live smoke (manual, non-blocking)", () => {
  it("consent -> real OTM mandate -> (if approved) P3P execute against a running insurer-sim in sandbox mode", async (ctx) => {
    const config = loadConfig(process.env);
    const app = buildServer({ config });
    await app.listen({ port: config.port, host: "127.0.0.1" });
    const amount = Number(process.env.SMOKE_AMOUNT_PAISE ?? 2_450_000);
    const quoteRef = process.env.SMOKE_QUOTE_REF ?? "";
    const hash = process.env.SMOKE_TERMS_HASH ?? "";
    const call = (method: string, url: string, body?: unknown) => app.inject({ method: method as never, url, ...(body ? { payload: body as never } : {}) });
    try {
      const consent = (await call("POST", "/consents", {
        approval_id: "apr_SMOKE", max_txn_paise: amount, terms_hash: hash || `sha256:${"0".repeat(64)}`,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(), return_url: "http://localhost:3000/return",
      })).json();
      console.log(`Approve: ${consent.consent_url}\nThen POST /consents/${consent.consent_id}/exchange {"code": "..."}`);
      for (let i = 0; i < 150 && (await call("GET", `/consents/${consent.consent_id}`)).json().status !== "granted"; i++) await sleep(2_000);
      const mandate = (await call("POST", "/mandates", { approval_id: "apr_SMOKE", consent_id: consent.consent_id, amount_paise: amount })).json();
      expect(mandate.status).toBe("pending");
      console.log(`Approve the mandate in the Pine hosted page: ${String(mandate.deep_link).split("?")[0]}?... (full link is in the API response)`);
      let status = "pending";
      for (let i = 0; i < 100 && status === "pending"; i++) { await sleep(3_000); status = (await call("GET", `/mandates/${mandate.mandate_id}`)).json().status; }
      saveEvidence("otm-mandate", { mandate: { ...mandate, deep_link: undefined }, final_status: status });
      if (status !== "active") ctx.skip(); // expected today: Pine-side 500 on OTM approval
      const exp = Math.floor(Date.now() / 1000) + 120;
      const gate_token = mintGateToken({ approval_id: "apr_SMOKE", terms_hash: hash, quote_ref: quoteRef, amount_paise: amount, exp }, config.gateSecret);
      const exec = await call("POST", "/payments/execute", {
        approval_id: "apr_SMOKE", gate_token, quote_ref: quoteRef, pay_url: `${config.insurerSimUrl}/v1/quotes/${quoteRef}/pay`,
        amount_paise: amount, terms_hash: hash, idempotency_key: `otm-${quoteRef}-${Date.now()}`,
      });
      saveEvidence("pine-sandbox-receipt", { http_status: exec.statusCode, receipt: exec.json() });
      expect(exec.json()).toMatchObject({ status: "succeeded", mode: "sandbox" });
    } finally {
      await app.close();
    }
  });
});
