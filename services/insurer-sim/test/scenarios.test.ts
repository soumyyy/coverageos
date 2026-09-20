import { describe, it, expect } from "vitest";
import type { Action, ComparableTerms, ProductVersion } from "@coverageos/contracts";
import { applyScenario, scaleBp } from "../src/scenarios.js";
import { buildComparableTerms } from "../src/terms.js";
import { findQuote, loadCorpus } from "../src/corpus.js";
import type { ScenarioName, ScenarioOverrides } from "../src/types.js";
import { REPO, heroContinuity, leafDiff } from "./helpers.js";

const corpus = loadCorpus({ repoRoot: REPO, source: "min" });
const flagship = corpus.products.get("test-flagship")!;
const legacy = corpus.products.get("test-legacy")!;
const termsFor = (p: ProductVersion, si: number, action: Action): ComparableTerms =>
  buildComparableTerms({ action, product: p, quote: findQuote(corpus, p.product_id, "persona_a", si)!, period_start: "2026-11-01", continuity: heroContinuity() });
const base = termsFor(flagship, 100_000_000, "migrate");
const run = (scenario: ScenarioName, action: Action, o: { product?: ProductVersion; terms?: ComparableTerms; overrides?: ScenarioOverrides } = {}) =>
  applyScenario({ scenario, action, terms: o.terms ?? base, product: o.product ?? flagship, overrides: o.overrides ?? {} });

describe("scaleBp", () => {
  it("rounds half up in integer arithmetic", () => {
    expect(scaleBp(5_200_000, 9_500)).toBe(4_940_000);
    expect(scaleBp(5_200_000, 11_800)).toBe(6_136_000);
    expect(scaleBp(101, 11_800)).toBe(119);
    expect(scaleBp(5, 5_000)).toBe(3);
  });
});

describe("applyScenario", () => {
  it("match is the identity and does not mutate its input", () => {
    const before = structuredClone(base);
    const r = run("match", "migrate");
    expect(r.terms).toEqual(base);
    expect(r.underwriting_note).toBeNull();
    expect(r.applied).toBe("match");
    expect(base).toEqual(before);
  });

  it("each mutation changes exactly the documented fields against match", () => {
    const rr = run("room_rent_modified", "migrate");
    expect(leafDiff(base, rr.terms)).toEqual(["premium_paise", "room_rent.bands[0].kind"]);
    expect(rr.terms.premium_paise).toBe(4_940_000);
    expect(rr.terms.room_rent.bands[0].kind).toBe("single_private_ac");
    expect(rr.underwriting_note).toBeNull();
    expect(rr.applied).toBe("room_rent_modified");
    expect(rr.note).toMatch(/illustrative/);

    const port = termsFor(flagship, 100_000_000, "port");
    const pl = run("port_underwriting_loading", "port", { terms: port });
    expect(leafDiff(port, pl.terms)).toEqual(["premium_paise"]);
    expect(pl.terms.premium_paise).toBe(6_136_000);
    expect(pl.underwriting_note!.startsWith("Accepted with 18% loading for MEMBER_02 (declared condition)")).toBe(true);
    expect(pl.note).toMatch(/illustrative/i);

    const vr = run("version_revised", "migrate");
    expect(leafDiff(base, vr.terms)).toEqual(["uin"]);
    expect(vr.terms.uin).toBe("TSTHLIP00002V022526");
    expect(vr.underwriting_note).toBeNull();
  });

  it("room_rent_modified takes the discount from cover evidence, then from an operator override", () => {
    const p = structuredClone(flagship);
    p.terms.optional_covers = { status: "known", value: ["Room Rent Modification: 7.5% discount"], evidence_ids: ["ev_X"], verified_by_human: true };
    const ev = run("room_rent_modified", "migrate", { product: p });
    expect(ev.terms.premium_paise).toBe(4_810_000);
    expect(ev.note).toMatch(/verified optional-cover evidence/);
    const ov = run("room_rent_modified", "migrate", { overrides: { room_rent_discount_percent: 10 } });
    expect(ov.terms.premium_paise).toBe(4_680_000);
    expect(ov.note).toMatch(/operator override/);
  });

  it.each([
    ["room_rent_modified on a renew", "room_rent_modified", "renew"],
    ["room_rent_modified on an si_change", "room_rent_modified", "si_change"],
    ["port_underwriting_loading on a renew", "port_underwriting_loading", "renew"],
    ["port_underwriting_loading on an si_change", "port_underwriting_loading", "si_change"],
  ] as const)("%s is not applicable: match terms plus a scenario_not_applicable note", (_n, scenario, action) => {
    const terms = termsFor(flagship, 100_000_000, action);
    const r = run(scenario, action, { terms });
    expect(r.terms).toEqual(terms);
    expect(r.applied).toBe("match");
    expect(r.requested).toBe(scenario);
    expect(r.underwriting_note!.startsWith(`scenario_not_applicable: ${scenario}`)).toBe(true);
  });

  it("room_rent_modified is not applicable without the optional cover or when already single private AC", () => {
    const t5 = termsFor(legacy, 50_000_000, "migrate");
    expect(run("room_rent_modified", "migrate", { product: legacy, terms: t5 }).applied).toBe("match");
    const t10 = termsFor(legacy, 100_000_000, "migrate");
    const p = structuredClone(legacy);
    p.terms.optional_covers = { status: "known", value: ["Room Rent Modification"], evidence_ids: [], verified_by_human: false };
    const r = run("room_rent_modified", "migrate", { product: p, terms: t10 });
    expect(r.applied).toBe("match");
    expect(r.underwriting_note).toMatch(/already single private AC/);
  });

  it("port_underwriting_loading also applies to a migrate (household A's demo recommendation)", () => {
    const mig = termsFor(flagship, 100_000_000, "migrate");
    const r = run("port_underwriting_loading", "migrate", { terms: mig });
    expect(r.applied).toBe("port_underwriting_loading");
    expect(leafDiff(mig, r.terms)).toEqual(["premium_paise"]);
    expect(r.terms.premium_paise).toBe(scaleBp(mig.premium_paise, 11800));
    expect(r.underwriting_note!.startsWith("Accepted with 18% loading for MEMBER_02 (declared condition)")).toBe(true);
  });

  it("port loading needs the loaded member on the policy; the operator can pick another", () => {
    const port = termsFor(flagship, 100_000_000, "port");
    const solo = { ...port, member_tokens: ["MEMBER_01"] };
    expect(run("port_underwriting_loading", "port", { terms: solo }).applied).toBe("match");
    const pick = run("port_underwriting_loading", "port", { terms: port, overrides: { loaded_member_token: "MEMBER_03", loading_percent: 25 } });
    expect(pick.terms.premium_paise).toBe(6_500_000);
    expect(pick.underwriting_note).toMatch(/25% loading for MEMBER_03/);
  });

  it("version_revised applies to any action and is not applicable to an unparsable UIN", () => {
    expect(run("version_revised", "renew", { terms: termsFor(flagship, 100_000_000, "renew") }).terms.uin).toBe("TSTHLIP00002V022526");
    const weird = { ...base, uin: "NOVERSION" };
    expect(run("version_revised", "migrate", { terms: weird }).applied).toBe("match");
  });
});
