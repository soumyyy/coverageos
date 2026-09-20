import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { termsHash } from "@coverageos/contracts";
import { PRODUCT_KEYS, buildComparableTerms, mergeTerms, productDerivedTerms, type AssemblyInputs } from "../src/terms.js";
import { findQuote, loadCorpus } from "../src/corpus.js";
import { SimError } from "../src/errors.js";
import {
  HERO, REPO, VECTORS_COPY, VECTORS_S06, continuityOf, heroContinuity, heroTerms, loadVectors, vector, vectorsAvailable,
} from "./helpers.js";

const corpus = loadCorpus({ repoRoot: REPO, source: "min" });
const heroInput = (): AssemblyInputs => structuredClone(vector(HERO).input);
const code = (fn: () => unknown): string | undefined => {
  try { fn(); } catch (e) { return (e as SimError).code; }
  return undefined;
};
const vectors = vectorsAvailable() ? loadVectors() : [];

describe("S06 vectors", () => {
  it("a vector file is present (fixtures/comparable_terms_vectors.json or the checked-in copy)", () => {
    expect(vectorsAvailable(), "see Task S10.2 step 6").toBe(true);
    expect(vectors.length).toBeGreaterThanOrEqual(6);
  });

  it.each(vectors.map((v) => [v.name, v] as const))("S06 vectors: %s product half, merge and terms_hash match", (_name, v) => {
    // product-derived half rebuilt from the vector's product terms and quote fields
    const product = productDerivedTerms({ ...v.input, period_start: v.output.period_start });
    expect(Object.keys(product).sort()).toEqual([...PRODUCT_KEYS].sort());
    for (const k of PRODUCT_KEYS) expect(product[k], k).toEqual(v.output[k]);
    // continuity-derived half taken from the vector's output, merged
    const merged = mergeTerms(v.input.action, product, continuityOf(v.output));
    expect(merged).toEqual(v.output);
    expect(termsHash(merged)).toBe(v.terms_hash);
  });

  it.skipIf(!(existsSync(VECTORS_S06) && existsSync(VECTORS_COPY)))(
    "S06 vector file and the checked-in copy have not diverged", () => {
      const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
      expect(read(VECTORS_COPY), "refresh the copy from fixtures/comparable_terms_vectors.json or delete it").toEqual(read(VECTORS_S06));
    });
});

describe("product-derived half", () => {
  it("is order-insensitive: the shuffled vector gives the same product half as the sorted one", () => {
    const half = (name: string) => {
      const v = vector(name);
      return productDerivedTerms({ ...v.input, period_start: v.output.period_start });
    };
    expect(half("mixed_rules_shuffled_inputs_same_hash")).toEqual(half("mixed_rules_sorted_and_filtered"));
  });

  it("refuses a product fact that is not known", () => {
    const i = { ...heroInput(), period_start: "2026-11-01" };
    i.terms.restoration = { status: "unknown" };
    expect(code(() => productDerivedTerms(i))).toBe("TERMS_NOT_VERIFIED");
  });

  it("refuses a sum insured no room-rent band covers", () => {
    const i = { ...heroInput(), period_start: "2026-11-01" };
    i.terms.room_rent = { ...i.terms.room_rent, value: { bands: [{ si_min_paise: 0, si_max_paise: 10, kind: "any_room" }], proportionate_deduction: false } };
    expect(code(() => productDerivedTerms(i))).toBe("TERMS_BAND_NOT_FOUND");
  });

  it("uses the smallest amount of a mandatory deductible option and ignores optional ones", () => {
    const i = { ...heroInput(), period_start: "2026-11-01" };
    const opts = (o: object[]) => ({ ...i.terms.deductible_options, value: o as never });
    i.terms.deductible_options = opts([{ kind: "aggregate", amounts_paise: [2_500_000, 1_000_000], mandatory: true }]);
    expect(productDerivedTerms(i).deductible_paise).toBe(1_000_000);
    i.terms.deductible_options = opts([{ kind: "aggregate", amounts_paise: [1_000_000], mandatory: false }]);
    expect(productDerivedTerms(i).deductible_paise).toBe(0);
  });
});

describe("buildComparableTerms (corpus + quote + caller continuity)", () => {
  it("reproduces the hero vector byte for byte (match hash)", () => {
    const built = buildComparableTerms({
      action: "migrate", product: corpus.products.get("test-flagship")!,
      quote: findQuote(corpus, "test-flagship", "persona_a", 100_000_000)!,
      period_start: heroTerms().period_start, continuity: heroContinuity(),
    });
    expect(built).toEqual(vector(HERO).output);
    expect(termsHash(built)).toBe(vector(HERO).terms_hash);
  });

  it("takes product-derived fields from the corpus and the quote, and continuity fields from the caller", () => {
    const cont = { ...heroContinuity(), cumulative_bonus_paise: 777 };
    const t = buildComparableTerms({
      action: "renew", product: corpus.products.get("test-legacy")!,
      quote: findQuote(corpus, "test-legacy", "persona_a", 50_000_000)!, period_start: "2026-11-01", continuity: cont,
    });
    expect([t.premium_paise, t.product_id, t.sum_insured_paise, t.cumulative_bonus_paise]).toEqual([3_650_000, "test-legacy", 50_000_000, 777]);
    expect(t.members).toEqual(cont.members);
    expect(t.room_rent.bands).toHaveLength(1);
  });
});
