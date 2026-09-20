import { describe, it, expect } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig INSURER_SIM_PORT", () => {
  it("defaults to 8200 and accepts a valid port", () => {
    expect(loadConfig({}).port).toBe(8200);
    expect(loadConfig({ INSURER_SIM_PORT: "9001" }).port).toBe(9001);
  });

  it.each(["abc", "", "0", "-1", "65536", "80.5", "8e3"])("rejects %j", (bad) => {
    expect(() => loadConfig({ INSURER_SIM_PORT: bad })).toThrow(/INSURER_SIM_PORT/);
  });
});

describe("buildServerFromConfig", () => {
  it("uses the given config and does not re-read the environment", async () => {
    const { buildServerFromConfig } = await import("../src/server.js");
    const cfg = loadConfig({}, { dataFile: null });
    process.env.PINE_MODE = "bogus";
    try {
      const app = buildServerFromConfig(cfg);
      expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    } finally {
      delete process.env.PINE_MODE;
    }
  });
});
