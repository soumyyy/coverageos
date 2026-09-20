import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadCorpus, findQuote, optionalCovers } from "../src/corpus.js";
import { REPO, fixture } from "./helpers.js";

describe("corpus loader", () => {
  const corpus = loadCorpus({ repoRoot: REPO, source: "min" });

  it("loads the three fixture products and six quotes", () => {
    expect([...corpus.products.keys()].sort()).toEqual(["test-flagship", "test-legacy", "test-other"]);
    expect(corpus.quotes).toHaveLength(6);
  });

  it("finds a quote by product, persona and sum insured", () => {
    const q = findQuote(corpus, "test-flagship", "persona_a", 100_000_000);
    expect(q?.premium_paise).toBe(5_200_000);
    expect(findQuote(corpus, "test-flagship", "persona_a", 1)).toBeUndefined();
    expect(findQuote(corpus, "test-flagship", "persona_zzz", 100_000_000)).toBeUndefined();
  });

  it("applies the fixture overlay: only test-flagship gets a Room Rent Modification cover", () => {
    expect(optionalCovers(corpus.products.get("test-flagship")!).some((c) => /room rent modification/i.test(c))).toBe(true);
    expect(optionalCovers(corpus.products.get("test-legacy")!)).toEqual([]);
  });

  it("verified layout loads only tier_a_verified products from corpus/products/*/terms.verified.json", () => {
    const root = mkdtempSync(join(tmpdir(), "sim-corpus-"));
    const base = fixture<Record<string, unknown>>("fixtures/corpus_min/test-flagship.json");
    for (const [id, verified] of [["p-ok", true], ["p-bad", false]] as const) {
      mkdirSync(join(root, "corpus", "products", id), { recursive: true });
      writeFileSync(join(root, "corpus", "products", id, "terms.verified.json"),
        JSON.stringify({ ...base, product_id: id, tier_a_verified: verified }));
    }
    mkdirSync(join(root, "corpus", "quotes", "p-ok"), { recursive: true });
    writeFileSync(join(root, "corpus", "quotes", "p-ok", "q1.json"),
      JSON.stringify({ ...fixture<Record<string, unknown>>("fixtures/corpus_min/quotes/q_test-flagship_10L.json"), product_id: "p-ok" }));
    const c = loadCorpus({ repoRoot: root, source: "verified" });
    expect([...c.products.keys()]).toEqual(["p-ok"]);
    expect(c.quotes).toHaveLength(1);
  });

  it("throws when the corpus is empty", () => {
    const root = mkdtempSync(join(tmpdir(), "sim-empty-"));
    expect(() => loadCorpus({ repoRoot: root, source: "verified" })).toThrow(/corpus is empty/);
  });
});
