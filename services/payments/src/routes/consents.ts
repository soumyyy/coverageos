import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context.js";

const view = (c: { consent_id: string; status: string; terms_binding: string }) =>
  ({ consent_id: c.consent_id, status: c.status, terms_binding: c.terms_binding });

export function registerConsents(app: FastifyInstance, ctx: AppContext): void {
  app.post("/consents", {
    schema: { body: {
      type: "object", additionalProperties: false,
      required: ["approval_id", "max_txn_paise", "terms_hash", "expires_at", "return_url"],
      properties: {
        approval_id: { type: "string", minLength: 1 }, max_txn_paise: { type: "integer", minimum: 1 },
        terms_hash: { type: "string", pattern: "^sha256:[0-9a-f]{64}$" }, expires_at: { type: "string", minLength: 10 },
        return_url: { type: "string", format: "uri" },
      },
    } },
  }, async (req, reply) => {
    const { row, consent_url } = await ctx.consents.create(req.body as never);
    return reply.status(201).send({ ...view(row), consent_url, status: "pending" });
  });

  app.get("/consents/:id", async (req) => view(await ctx.consents.get((req.params as { id: string }).id)));

  app.post("/consents/:id/callback", { schema: { body: {
    type: "object", additionalProperties: false, required: ["code", "state"],
    properties: { code: { type: "string", minLength: 1, maxLength: 4096 }, state: { type: "string", minLength: 32, maxLength: 256 } },
  } } }, async (req) => {
    const id = (req.params as { id: string }).id;
    const body = req.body as { code: string; state: string };
    return view(await ctx.consents.handleCallback(body, id));
  });

  app.post("/consents/:id/exchange", { schema: { body: { type: "object", required: ["code"], properties: { code: { type: "string", minLength: 1 } } } } },
    async (req) => view(await ctx.consents.grantWithCode((req.params as { id: string }).id, (req.body as { code: string }).code)));

  app.get("/grantex/callback", async (req, reply) => {
    const q = req.query as { state?: string; code?: string; error?: string };
    const c = await ctx.consents.handleCallback({ state: q.state ?? "", code: q.code, error: q.error });
    return reply.redirect(c.return_url, 302);
  });
}
