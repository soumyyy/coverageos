import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { canonicalJson, termsHash } from "../src/hash.js";

const vectors = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../fixtures/hash_vectors.json", import.meta.url)), "utf8"),
) as { name: string; input: unknown; canonical: string; hash: string }[];

describe("canonical hash parity with Python", () => {
  for (const v of vectors) {
    it(v.name, () => {
      expect(canonicalJson(v.input)).toBe(v.canonical);
      expect(termsHash(v.input)).toBe(v.hash);
    });
  }
  it("rejects tiny floats", () => {
    expect(() => canonicalJson({ x: 0.00001 })).toThrow();
  });
});
