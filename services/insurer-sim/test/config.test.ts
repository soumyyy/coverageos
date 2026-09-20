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
