import { describe, it, expect } from "vitest";
import { testServer } from "./helpers.js";

describe("health", () => {
  it("returns ok, labels itself simulated and reports scenario and merchant mode", async () => {
    const app = testServer();
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ok: true, scenario: "match", merchant_mode: "mock", corpus: "min", source_type: "simulated_insurer",
    });
    expect(res.headers["x-coverageos-source"]).toBe("simulated_insurer");
  });

  it("unknown routes return the error envelope with a 404", async () => {
    const app = testServer();
    const res = await app.inject({ method: "GET", url: "/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "NOT_FOUND", message: "route GET /nope not found", details: {} } });
  });
});
