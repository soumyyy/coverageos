import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context.js";
import { AppError } from "../errors.js";
import { verifyPineWebhook } from "../webhook-signature.js";

export function registerWebhooks(app: FastifyInstance, ctx: AppContext): void {
  // Encapsulated so only this route receives the raw string body (needed for the HMAC).
  app.register(async (scope) => {
    scope.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => done(null, body));
    scope.post("/webhooks/pine", async (req) => {
      const secret = ctx.config.pine.webhookSecret;
      if (!secret) throw new AppError(503, "WEBHOOK_NOT_CONFIGURED", "PINE_WEBHOOK_SECRET is not set");
      const raw = String(req.body ?? "");
      const h = req.headers;
      const valid = verifyPineWebhook({
        secretB64: secret, id: String(h["webhook-id"] ?? ""), timestamp: String(h["webhook-timestamp"] ?? ""),
        signatureHeader: String(h["webhook-signature"] ?? ""), rawBody: raw, nowSec: Math.floor(ctx.now() / 1000),
      });
      if (!valid) throw new AppError(401, "INVALID_SIGNATURE", "webhook signature invalid");
      let evt: any = {};
      try { evt = JSON.parse(raw); } catch { throw new AppError(400, "INVALID_REQUEST", "webhook body is not JSON"); }
      const data = evt?.data ?? {};
      const row = ctx.store.findPayment({
        order_id: typeof data.order_id === "string" ? data.order_id : undefined,
        ref: typeof data.merchant_order_reference === "string" ? data.merchant_order_reference : undefined,
      });
      if (!row) return { ok: true, matched: false };
      await ctx.payments.refreshByRow(row); // re-read from Pine; never trust the webhook body for status
      return { ok: true, matched: true };
    });
  });
}
