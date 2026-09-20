import { describe, it, expect } from "vitest";
import { newId } from "../src/ids.js";

describe("ids", () => {
  it("prefixed 26-char ULIDs that sort by time", () => {
    const a = newId("pay", 1_000_000_000_000);
    const b = newId("pay", 1_000_000_001_000);
    expect(a).toMatch(/^pay_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(a.slice(4, 14) < b.slice(4, 14)).toBe(true);
  });
});
