import type { Fetch } from "../http.js";

export interface FakePine {
  fetch: Fetch;
  calls: { method: string; path: string; body?: any }[];
  /** What POST /mpp/v1/debit returns: 200 SUCCESS or 202 PENDING. */
  debitMode: "success" | "pending";
  /** Consumed one per GET /mpp/v1/debit/:key; the last value repeats. */
  debitStatuses: string[];
}

const json = (status: number, obj: unknown) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });

export function createFakePine(): FakePine {
  let seq = 0;
  let getIdx = 0;
  const fp: FakePine = {
    calls: [], debitMode: "success", debitStatuses: ["SUCCESS"],
    fetch: async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url);
      const method = (init?.method ?? "GET").toUpperCase();
      const body = typeof init?.body === "string" && init.body ? JSON.parse(init.body) : undefined;
      fp.calls.push({ method, path: url.pathname, body });
      if (url.pathname === "/api/auth/v1/token") {
        return json(200, { access_token: "fake-access-token", expires_at: new Date(Date.now() + 3_600_000).toISOString() });
      }
      if (url.pathname === "/mpp/v1/token") {
        return json(200, {
          payment_token: `ptok_${String(body.challenge_id).slice(3, 15)}`, payment_method: body.payment_method,
          payment_method_reference_id: "otm_fake_mandate_1", challenge_id: body.challenge_id, payment_amount: body.payment_amount,
        });
      }
      if (url.pathname === "/mpp/v1/debit" && method === "POST") {
        seq += 1;
        const common = { merchant_order_reference: body.merchant_order_reference, amount: body.payment_amount, payment_method: body.payment_method, order_id: `v1-fake-order-${seq}` };
        return fp.debitMode === "pending"
          ? json(202, { status: "PENDING", ...common })
          : json(200, { status: "SUCCESS", capture_id: `cap_fake_${seq}`, settled_at: new Date().toISOString(), ...common });
      }
      const m = url.pathname.match(/^\/mpp\/v1\/debit\/(.+)$/);
      if (m && method === "GET") {
        const status = fp.debitStatuses[Math.min(getIdx, fp.debitStatuses.length - 1)]!;
        getIdx += 1;
        return json(200, { status, merchant_order_reference: decodeURIComponent(m[1]!), order_id: `v1-fake-order-${Math.max(seq, 1)}` });
      }
      return json(404, { code: "NOT_FOUND", message: "fake Pine has no such route" });
    },
  };
  return fp;
}

/** Pine URLs go to the fake; everything else (the insurer-sim merchant) goes to `next`. */
export function routeToFake(fake: FakePine, next: Fetch, baseUrl: string): Fetch {
  return ((input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    return url.startsWith(baseUrl) ? fake.fetch(input, init) : next(input, init);
  }) as Fetch;
}
