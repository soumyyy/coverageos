import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SimStore } from "../src/store.js";
import type { StoredQuote } from "../src/types.js";

const quote = { quote_ref: "qr_AAAAAAAAAAAA" } as StoredQuote;

describe("SimStore", () => {
  it("keeps quotes in memory when no file is configured", () => {
    const s = new SimStore(null);
    s.putQuote(quote);
    expect(s.getQuote("qr_AAAAAAAAAAAA")).toEqual(quote);
    expect(s.getQuote("nope")).toBeUndefined();
  });

  it("persists to the data file and reloads after a restart", () => {
    const file = join(mkdtempSync(join(tmpdir(), "sim-store-")), "nested", "insurer_sim.json");
    const a = new SimStore(file);
    a.putQuote(quote);
    a.putProposal({ proposal_id: "prop_A", quote_ref: "qr_AAAAAAAAAAAA", request: {} as never });
    expect(existsSync(file)).toBe(true);
    const b = new SimStore(file);
    expect(b.getQuote("qr_AAAAAAAAAAAA")).toEqual(quote);
    expect(b.getProposal("prop_A")?.quote_ref).toBe("qr_AAAAAAAAAAAA");
  });
});
