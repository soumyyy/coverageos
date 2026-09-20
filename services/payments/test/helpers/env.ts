import { loadConfig, type Config } from "../../src/config.js";

export const GATE_SECRET = "test-gate-secret-not-real";

export function testConfig(over: Record<string, string> = {}): Config {
  return loadConfig({ PINE_MODE: "mock", GATE_HMAC_SECRET: GATE_SECRET, PAYMENTS_DB_PATH: ":memory:", ...over });
}
