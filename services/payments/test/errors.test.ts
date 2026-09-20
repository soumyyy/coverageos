import { describe, it, expect } from "vitest";
import Fastify from "fastify";
import { AppError, installErrorHandler } from "../src/errors.js";

describe("error envelope", () => {
  it("wraps AppError, validation errors, 404 and unknown errors", async () => {
    const app = Fastify();
    installErrorHandler(app);
    app.get("/boom", async () => { throw new AppError(422, "SOME_CODE", "nope", { a: 1 }); });
    app.get("/crash", async () => { throw new Error("secret-token-abc"); });
    app.post("/v", { schema: { body: { type: "object", required: ["n"], properties: { n: { type: "integer" } } } } }, async () => ({}));
    const a = await app.inject({ url: "/boom" });
    expect(a.statusCode).toBe(422);
    expect(a.json()).toEqual({ error: { code: "SOME_CODE", message: "nope", details: { a: 1 } } });
    const b = await app.inject({ url: "/crash" });
    expect(b.statusCode).toBe(500);
    expect(b.body).not.toContain("secret-token-abc");
    expect(b.json().error.code).toBe("INTERNAL_ERROR");
    const c = await app.inject({ method: "POST", url: "/v", payload: { n: "x" } });
    expect(c.statusCode).toBe(400);
    expect(c.json().error.code).toBe("INVALID_REQUEST");
    const d = await app.inject({ url: "/missing" });
    expect(d.statusCode).toBe(404);
    expect(d.json().error.code).toBe("NOT_FOUND");
  });
});
