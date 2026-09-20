import { describe, it, expect } from "vitest";
import { loadConfig, RAIL_CAP_PAISE } from "../src/config.js";

describe("config", () => {
  it("defaults to mock with a dev gate secret", () => {
    const c = loadConfig({});
    expect(c.mode).toBe("mock");
    expect(c.gateSecret.length).toBeGreaterThan(0);
    expect(c.pine.baseUrl).toBe("https://pluraluat.v2.pinepg.in");
  });
  it("rejects an unknown mode", () => {
    expect(() => loadConfig({ PINE_MODE: "nope" })).toThrow(/PINE_MODE/);
  });
  it("fallback_checkout lists missing env NAMES only", () => {
    let msg = "";
    try { loadConfig({ PINE_MODE: "fallback_checkout", PINE_CLIENT_ID: "SECRETVALUE" }); } catch (e) { msg = String(e); }
    expect(msg).toContain("PINE_CLIENT_SECRET");
    expect(msg).toContain("GRANTEX_API_KEY");
    expect(msg).toContain("GATE_HMAC_SECRET");
    expect(msg).not.toContain("SECRETVALUE");
  });
  it("accepts PINELABS_* aliases", () => {
    const c = loadConfig({
      PINE_MODE: "sandbox", PINELABS_CLIENT_ID: "a", PINELABS_CLIENT_SECRET: "b", PINELABS_MERCHANT_ID: "m",
      GRANTEX_API_KEY: "k", GRANTEX_AGENT_ID: "ag_1", GATE_HMAC_SECRET: "g", GRANTEX_REDIRECT_URI: "https://x.example/cb",
    });
    expect(c.pine.clientId).toBe("a");
    expect(c.pine.merchantId).toBe("m");
  });
  it("exposes the rail cap in paise", () => {
    expect(RAIL_CAP_PAISE).toBe(10_000_000);
  });
});
