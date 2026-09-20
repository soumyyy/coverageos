import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type { FinalTerms } from "@coverageos/contracts";
import { FIXED_NOW, proposalBody, testServer } from "./helpers.js";
import { addYearMinusDay } from "../src/issuance.js";

async function quote(app: FastifyInstance, body = proposalBody()): Promise<{ id: string; ft: FinalTerms }> {
  const id = (await app.inject({ method: "POST", url: "/v1/proposals", payload: body })).json().proposal_id as string;
  const ft = (await app.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` })).json() as FinalTerms;
  return { id, ft };
}
const issue = (app: FastifyInstance, ref: string, terms_hash: string, payment_ref: string) =>
  app.inject({ method: "POST", url: `/v1/quotes/${ref}/issue`, payload: { terms_hash, payment_ref } });

describe("issue and issuance routes", () => {
  it("issues a simulated policy for the stored terms", async () => {
    const app = testServer();
    const { ft } = await quote(app);
    const res = await issue(app, ft.quote_ref, ft.terms_hash, "pay_1");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      issuance: {
        simulated_policy_ref: `SIM-${ft.quote_ref.slice(3)}`, period_start: "2026-11-01", period_end: "2027-10-31",
        product_id: "test-flagship", uin: "TSTHLIP00002V012526", sum_insured_paise: 100_000_000, premium_paise: 5_200_000,
      },
      payment_ref: "pay_1", issued_at: FIXED_NOW.toISOString(), source_type: "simulated_insurer",
    });
    expect(res.headers["x-coverageos-source"]).toBe("simulated_insurer");
  });

  it("is idempotent by payment_ref: a replay returns the same 200", async () => {
    const app = testServer();
    const { ft } = await quote(app);
    const a = await issue(app, ft.quote_ref, ft.terms_hash, "pay_1");
    const b = await issue(app, ft.quote_ref, ft.terms_hash, "pay_1");
    expect(b.statusCode).toBe(200);
    expect(b.json()).toEqual(a.json());
  });

  it("returns 409 ALREADY_ISSUED for a different payment_ref", async () => {
    const app = testServer();
    const { ft } = await quote(app);
    await issue(app, ft.quote_ref, ft.terms_hash, "pay_1");
    const res = await issue(app, ft.quote_ref, ft.terms_hash, "pay_2");
    expect([res.statusCode, res.json().error.code]).toEqual([409, "ALREADY_ISSUED"]);
    expect((await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` })).json().payment_ref).toBe("pay_1");
  });

  it("returns 409 TERMS_HASH_MISMATCH and stores nothing when the hash is not the current one", async () => {
    const app = testServer();
    const { ft } = await quote(app);
    const other = "sha256:" + "0".repeat(64);
    const res = await issue(app, ft.quote_ref, other, "pay_1");
    expect([res.statusCode, res.json().error.code]).toEqual([409, "TERMS_HASH_MISMATCH"]);
    expect(res.json().error.details).toEqual({ presented: other, current: ft.terms_hash });
    expect((await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` })).statusCode).toBe(404);
  });

  it("GET issuance is 404 before issuing and returns the stored issuance after", async () => {
    const app = testServer();
    const { ft } = await quote(app);
    const before = await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` });
    expect([before.statusCode, before.json().error.code]).toEqual([404, "ISSUANCE_NOT_FOUND"]);
    const issued = await issue(app, ft.quote_ref, ft.terms_hash, "pay_1");
    const after = await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` });
    expect(after.json()).toEqual(issued.json());
  });

  it("404s an unknown quote and validates the body", async () => {
    const app = testServer();
    expect((await issue(app, "qr_NOPE", "sha256:x", "p")).json().error.code).toBe("QUOTE_NOT_FOUND");
    const { ft } = await quote(app);
    const res = await app.inject({ method: "POST", url: `/v1/quotes/${ft.quote_ref}/issue`, payload: { terms_hash: ft.terms_hash } });
    expect([res.statusCode, res.json().error.code]).toEqual([422, "VALIDATION_ERROR"]);
  });

  it("issues the mutated premium and UIN, freezes the quote, and survives a restart", async () => {
    const dataFile = join(mkdtempSync(join(tmpdir(), "sim-issue-")), "insurer_sim.json");
    const a = testServer({ dataFile });
    await a.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "room_rent_modified" } });
    const { id, ft } = await quote(a);
    const res = await issue(a, ft.quote_ref, ft.terms_hash, "pay_1");
    expect(res.json().issuance.premium_paise).toBe(4_940_000);
    // frozen: flipping the scenario no longer changes what the proposal returns
    await a.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "version_revised" } });
    const again = (await a.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` })).json() as FinalTerms;
    expect(again.terms_hash).toBe(ft.terms_hash);
    // restart
    const b = testServer({ dataFile });
    const replay = await issue(b, ft.quote_ref, ft.terms_hash, "pay_1");
    expect(replay.json()).toEqual(res.json());
  });

  it("computes period_end as one year minus a day", () => {
    expect(addYearMinusDay("2026-11-01")).toBe("2027-10-31");
    expect(addYearMinusDay("2028-02-29")).toBe("2029-02-28");
    expect(addYearMinusDay("2026-01-01")).toBe("2026-12-31");
  });
});
