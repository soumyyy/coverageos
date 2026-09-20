import { describe, it, expect } from "vitest";
import { HttpGrantex, MockGrantex } from "../src/grantex.js";
import { fetchVia, strictAgent } from "./helpers/mock-agent.js";
import { AppError } from "../src/errors.js";

const cfg = { baseUrl: "https://api.grantex.dev", apiKey: "gx-key-not-real", agentId: "ag_test", redirectUri: "https://x.example/cb", principalId: "p1" };

describe("HttpGrantex (raw API, per spike findings)", () => {
  it("authorize sends the wildcard cap scope, redirectUri and a 32+ char state", async () => {
    const agent = strictAgent();
    let sent: any;
    agent.get(cfg.baseUrl).intercept({ path: "/v1/authorize", method: "POST" })
      .reply((o) => { sent = JSON.parse(String(o.body)); return { statusCode: 201, data: { authRequestId: "req_1", consentUrl: "https://grantex.dev/consent?req=req_1" } }; });
    const g = new HttpGrantex(cfg, fetchVia(agent));
    const state = "s".repeat(43);
    const r = await g.authorize({ principalId: "p1", scopes: ["mpp:payment:initiate", "mpp:payment:max_txn_paise:*"], redirectUri: cfg.redirectUri, state, expiresIn: "24h" });
    expect(r).toEqual({ authRequestId: "req_1", consentUrl: "https://grantex.dev/consent?req=req_1" });
    expect(sent).toMatchObject({ agentId: "ag_test", principalId: "p1", redirectUri: cfg.redirectUri, state });
    expect(sent.scopes).toContain("mpp:payment:max_txn_paise:*");
  });
  it("exchange uses raw POST /v1/token with redirectUri", async () => {
    const agent = strictAgent();
    let sent: any;
    agent.get(cfg.baseUrl).intercept({ path: "/v1/token", method: "POST" })
      .reply((o) => { sent = JSON.parse(String(o.body)); return { statusCode: 200, data: { grantToken: "jwt.a.b", grantId: "grnt_1" } }; });
    const r = await new HttpGrantex(cfg, fetchVia(agent)).exchange({ code: "c1", redirectUri: cfg.redirectUri });
    expect(r).toEqual({ grantToken: "jwt.a.b", grantId: "grnt_1" });
    expect(sent).toEqual({ code: "c1", agentId: "ag_test", redirectUri: cfg.redirectUri });
  });
  it("allocateBudget posts paise and INR", async () => {
    const agent = strictAgent();
    let sent: any;
    agent.get(cfg.baseUrl).intercept({ path: "/v1/budget/allocate", method: "POST" })
      .reply((o) => { sent = JSON.parse(String(o.body)); return { statusCode: 201, data: { remainingBudget: 5 } }; });
    await new HttpGrantex(cfg, fetchVia(agent)).allocateBudget({ grantId: "grnt_1", initialBudget: 2_450_000 });
    expect(sent).toEqual({ grantId: "grnt_1", initialBudget: 2_450_000, currency: "INR" });
  });
  it("maps upstream errors without leaking body or key", async () => {
    const agent = strictAgent();
    agent.get(cfg.baseUrl).intercept({ path: "/v1/authorize", method: "POST" })
      .reply(400, { code: "INVALID_SCOPE", message: "Requested scopes exceed the Agent registration gx-key-not-real" });
    const err = await new HttpGrantex(cfg, fetchVia(agent))
      .authorize({ principalId: "p", scopes: [], redirectUri: cfg.redirectUri, state: "s".repeat(40), expiresIn: "24h" })
      .catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(502);
    expect(err.details).toEqual({ upstream_status: 400, upstream_code: "INVALID_SCOPE" });
    expect(JSON.stringify(err.details)).not.toContain("gx-key");
  });
});

describe("MockGrantex", () => {
  it("is deterministic and offline", async () => {
    const g = new MockGrantex();
    const a = await g.authorize({ principalId: "p", scopes: [], redirectUri: "https://x", state: "abcdefgh".repeat(5), expiresIn: "24h" });
    expect(a.consentUrl).toContain(a.authRequestId);
    expect(await g.exchange({ code: "mock-code", redirectUri: "https://x" })).toEqual({ grantToken: "mock.grant.jwt", grantId: "grnt_mock" });
    await expect(g.allocateBudget({ grantId: "grnt_mock", initialBudget: 1 })).resolves.toBeUndefined();
  });
});
