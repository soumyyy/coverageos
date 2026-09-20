import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type { ComparableTerms, FinalTerms } from "@coverageos/contracts";
import { FIXED_NOW, HERO, heroContinuity, heroTerms, testServer, proposalBody, renewalBody, vector } from "./helpers.js";

const post = (app: FastifyInstance, url: string, payload: unknown) => app.inject({ method: "POST", url, payload: payload as object });
const put = (app: FastifyInstance, scenario: string, overrides?: object) =>
  app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario, ...(overrides ? { overrides } : {}) } });
async function finalTerms(app: FastifyInstance, body = proposalBody()) {
  const p = await post(app, "/v1/proposals", body);
  expect(p.statusCode).toBe(200);
  const id = p.json().proposal_id as string;
  const r = await app.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` });
  return { id, res: r, ft: r.json() as FinalTerms };
}

describe("quote routes", () => {
  it("match: proposal final-terms hash equals the shared vector hash", async () => {
    const app = testServer();
    const p = await post(app, "/v1/proposals", proposalBody());
    expect(p.json()).toMatchObject({ source_type: "simulated_insurer" });
    expect(p.json().proposal_id).toMatch(/^prop_[0-9A-F]{12}$/);
    const { ft, res } = await finalTerms(app);
    expect(ft.terms_hash).toBe(vector(HERO).terms_hash);
    expect(ft.terms).toEqual(vector(HERO).output);
    expect(ft.quote_ref).toMatch(/^qr_[0-9A-F]{12}$/);
    expect(ft.pay_url).toBe(`http://localhost:8200/v1/quotes/${ft.quote_ref}/pay`);
    expect(ft.source_type).toBe("simulated_insurer");
    expect(ft.underwriting_note).toBeNull();
    expect(ft.fetched_at).toBe(FIXED_NOW.toISOString());
    expect(res.headers["x-sim-scenario"]).toBe("match");
  });

  it("never echoes product-derived fields from context", async () => {
    const app = testServer();
    // context is the approved ComparableTerms: tamper with every product-derived field in it
    const ctx = { ...heroTerms(), premium_paise: 1, uin: "HACKED", product_id: "other", deductible_paise: 99, room_rent: { bands: [], proportionate_deduction: true }, copays: [], sublimits: [{ category: "other" }] };
    const { ft } = await finalTerms(app, proposalBody({ context: ctx }));
    expect(ft.terms_hash).toBe(vector(HERO).terms_hash);
  });

  it("room_rent_modified on a renewal returns match terms with scenario_not_applicable", async () => {
    const app = testServer();
    const base = (await post(app, "/v1/renewal-quotes", renewalBody())).json() as FinalTerms;
    expect(base.terms.action).toBe("renew");
    await put(app, "room_rent_modified");
    const res = await post(app, "/v1/renewal-quotes", renewalBody());
    const ft = res.json() as FinalTerms;
    expect(res.statusCode).toBe(200);
    expect(ft.terms).toEqual(base.terms);
    expect(ft.terms_hash).toBe(base.terms_hash);
    expect(ft.underwriting_note).toMatch(/^scenario_not_applicable: room_rent_modified/);
    expect(res.headers["x-sim-scenario"]).toBe("match");
    expect(res.headers["x-sim-scenario-requested"]).toBe("room_rent_modified");
  });

  it("hero: flipping the scenario after the proposal changes the final terms under the same quote_ref", async () => {
    const app = testServer();
    const { id, ft: first } = await finalTerms(app);
    await put(app, "room_rent_modified");
    const res = await app.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` });
    const ft = res.json() as FinalTerms;
    expect(ft.quote_ref).toBe(first.quote_ref);
    expect(ft.terms.premium_paise).toBe(4_940_000);
    expect(ft.terms.room_rent.bands[0].kind).toBe("single_private_ac");
    expect(ft.terms_hash).not.toBe(first.terms_hash);
    expect(res.headers["x-sim-scenario"]).toBe("room_rent_modified");
  });

  it("port_underwriting_loading raises the premium and adds the underwriting note", async () => {
    const app = testServer();
    await put(app, "port_underwriting_loading");
    const { ft } = await finalTerms(app, proposalBody({ action: "port", product_id: "test-other" }));
    expect(ft.terms.premium_paise).toBe(5_310_000); // 4,500,000 x 1.18
    expect(ft.underwriting_note!.startsWith("Accepted with 18% loading for MEMBER_02 (declared condition)")).toBe(true);
  });

  it("version_revised bumps the UIN version on a renewal", async () => {
    const app = testServer();
    await put(app, "version_revised");
    const ft = (await post(app, "/v1/renewal-quotes", renewalBody())).json() as FinalTerms;
    expect(ft.terms.uin).toBe("TSTHLIP00002V022526");
  });

  it("rejects raw identifiers: only tokens are accepted", async () => {
    const app = testServer();
    const res = await post(app, "/v1/proposals", proposalBody({ member_tokens: ["+919999999999"] }));
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("NOT_A_TOKEN");
    const res2 = await post(app, "/v1/renewal-quotes", renewalBody({ policy_token: "1234-5678" }));
    expect(res2.json().error.code).toBe("NOT_A_TOKEN");
  });

  it("validates the request and reports missing corpus data", async () => {
    const app = testServer();
    expect((await post(app, "/v1/proposals", proposalBody({ action: "renew" }))).json().error.code).toBe("VALIDATION_ERROR");
    expect((await post(app, "/v1/proposals", proposalBody({ sum_insured_paise: 12.5 }))).json().error.code).toBe("VALIDATION_ERROR");
    expect((await post(app, "/v1/proposals", proposalBody({ context: { ...heroContinuity(), members: [] } }))).json().error.code).toBe("VALIDATION_ERROR");
    const nf = await post(app, "/v1/proposals", proposalBody({ product_id: "nope" }));
    expect([nf.statusCode, nf.json().error.code]).toEqual([404, "PRODUCT_NOT_FOUND"]);
    const nq = await post(app, "/v1/proposals", proposalBody({ sum_insured_paise: 7 }));
    expect([nq.statusCode, nq.json().error.code]).toEqual([404, "QUOTE_NOT_FOUND"]);
    const np = await app.inject({ method: "GET", url: "/v1/proposals/prop_NOPE/final-terms" });
    expect([np.statusCode, np.json().error.code]).toEqual([404, "PROPOSAL_NOT_FOUND"]);
  });

  it("persists quotes and proposals to the data file across a restart", async () => {
    const dataFile = join(mkdtempSync(join(tmpdir(), "sim-restart-")), "insurer_sim.json");
    const a = testServer({ dataFile });
    const { id, ft } = await finalTerms(a);
    const b = testServer({ dataFile });
    const again = (await b.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` })).json() as FinalTerms;
    expect(again.quote_ref).toBe(ft.quote_ref);
    expect(again.terms_hash).toBe(ft.terms_hash);
  });
});
