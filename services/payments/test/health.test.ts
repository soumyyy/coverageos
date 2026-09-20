import { describe, it, expect } from "vitest";
import { buildServer } from "../src/server.js";
import { testConfig } from "./helpers/env.js";

describe("health", () => {
  it("returns ok, mode and pine_reachable", async () => {
    const app = buildServer({ config: testConfig() });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, mode: "mock", pine_reachable: true });
  });
});
