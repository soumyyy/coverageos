import { describe, it, expect } from "vitest";
import { testServer } from "./helpers.js";
import { proposalBody } from "./helpers.js";

describe("scenario control", () => {
  it("PUT /v1/_scenario returns 404 when DEMO_MODE is unset", async () => {
    const app = testServer({ demoMode: false });
    const put = await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "version_revised" } });
    expect(put.statusCode).toBe(404);
    expect(put.json().error.code).toBe("NOT_FOUND");
    expect((await app.inject({ method: "GET", url: "/v1/_scenario" })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/health" })).json().scenario).toBe("match");
  });

  it("GET returns the current scenario and PUT replaces it", async () => {
    const app = testServer();
    expect((await app.inject({ method: "GET", url: "/v1/_scenario" })).json()).toEqual({ scenario: "match", overrides: {}, source_type: "simulated_insurer" });
    const put = await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "port_underwriting_loading", overrides: { loading_percent: 25 } } });
    expect(put.json()).toEqual({ scenario: "port_underwriting_loading", overrides: { loading_percent: 25 }, source_type: "simulated_insurer" });
    expect((await app.inject({ method: "GET", url: "/health" })).json().scenario).toBe("port_underwriting_loading");
    const reset = await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "match" } });
    expect(reset.json().overrides).toEqual({});
  });

  it("rejects unknown scenarios and unknown override keys", async () => {
    const app = testServer();
    const bad = await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "bonus_reduced_after_claim" } });
    expect([bad.statusCode, bad.json().error.code]).toEqual([422, "VALIDATION_ERROR"]);
    const bad2 = await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "match", overrides: { premium: 1 } } });
    expect(bad2.statusCode).toBe(422);
  });

  it("applies overrides to the next final terms", async () => {
    const app = testServer();
    await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "room_rent_modified", overrides: { room_rent_discount_percent: 10 } } });
    const p = await app.inject({ method: "POST", url: "/v1/proposals", payload: proposalBody() });
    const ft = (await app.inject({ method: "GET", url: `/v1/proposals/${p.json().proposal_id}/final-terms` })).json();
    expect(ft.terms.premium_paise).toBe(4_680_000);
  });
});
