import type { FastifyInstance } from "fastify";
import { TERMS_HASH, AMOUNT } from "./fixtures.js";
import type { makeClock } from "./clock.js";

type Clock = ReturnType<typeof makeClock>;

export async function createConsent(app: FastifyInstance, approval_id: string, over: object = {}) {
  const r = await app.inject({
    method: "POST", url: "/consents",
    payload: { approval_id, max_txn_paise: AMOUNT, terms_hash: TERMS_HASH, expires_at: "2026-09-26T10:00:00Z", return_url: "http://localhost:3000/r", ...over },
  });
  return r.json() as { consent_id: string };
}

/** Consent granted (mock: +1 s) and OTM mandate active (mock: +2 s). Returns the mandate id. */
export async function readyApproval(app: FastifyInstance, clock: Clock, approval_id: string, amount = AMOUNT): Promise<string> {
  const c = await createConsent(app, approval_id);
  clock.advance(1_000);
  await app.inject({ url: `/consents/${c.consent_id}` });
  const m = (await app.inject({ method: "POST", url: "/mandates", payload: { approval_id, consent_id: c.consent_id, amount_paise: amount } })).json();
  clock.advance(2_000);
  await app.inject({ url: `/mandates/${m.mandate_id}` });
  return m.mandate_id as string;
}
