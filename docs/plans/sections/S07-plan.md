# S07: Payments Service Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Fastify payments service (:8100) that takes consent, sets up a mandate, and pays the insurer only when core's gate token is valid, in three modes: `mock` (offline P3P 402 cycle), `fallback_checkout` (gate-then-checkout on Pine UAT Orders API, proven live 2026-09-20) and `sandbox` (real OTM, not blocking).

**Architecture:** Thin routes over four small pieces.
- `Store` (SQLite): consents, mandates, payments. No PII.
- `ConsentService` + `GrantexApi` (mock or raw HTTP).
- `MandateRail` (mock, no-op checkout, sandbox OTM).
- `PayRail` (`P3PPayRail` for mock and sandbox, `CheckoutPayRail` for fallback), driven by `PaymentService`, which owns gate-token checks, idempotency and polling.

All outbound HTTP goes through one injectable `fetch` built on undici, so tests can prove that an invalid gate token causes no outbound request.

**Tech Stack:** TypeScript strict (NodeNext ESM), Fastify 5, better-sqlite3, vitest, undici (`MockAgent`), `p3p-client-sdk@1.3.0`, `p3p-server-sdk@1.3.0`, `@coverageos/contracts` (workspace).

**Spec:** `docs/specs/sections/S07-payments-pine.md` (§2 API, §3 modes, §3.1 findings, §5 fallback tiers, §7 acceptance). `docs/plans/sections/rail-slice-interfaces.md` is binding and wins over the spec. Proven calls: `services/payments/spike/` (`local-402-proof.mjs`, `merchant.mjs`, `live-sandbox.mjs`, `grantex-consent.mjs`, `README.md` §2, §5).

## Global Constraints

- TypeScript strict. Money is integer paise. IDs are prefixed ULIDs (`con_`, `mnd_`, `pay_`).
- Never log tokens, secrets, card, phone or VPA data. Fastify `logger:false`. Error `details` never carry upstream bodies, only upstream status and code.
- No real card numbers, phone numbers, keys or captured Pine responses in code, fixtures or committed output. Manual steps link to https://www.pinelabs.com/docs/online-payments/test-card-details instead of quoting a card. Evidence goes under gitignored `services/payments/evidence/`.
- Errors everywhere: `{"error":{"code","message","details"}}`.
- Env names (exactly what the spike runner reads; `PINELABS_CLIENT_ID|SECRET|MERCHANT_ID` are accepted as aliases): `PINE_MODE`, `PINE_CLIENT_ID`, `PINE_CLIENT_SECRET`, `PINE_MERCHANT_ID`, `GRANTEX_API_KEY`, `GRANTEX_AGENT_ID`, `GATE_HMAC_SECRET`. Extras introduced here: `PINE_BASE_URL`, `PINE_WEBHOOK_SECRET`, `PINE_CHECKOUT_RETURN_URL`, `PINE_TEST_MOBILE` (sandbox only, never stored), `GRANTEX_BASE_URL`, `GRANTEX_REDIRECT_URI`, `GRANTEX_PRINCIPAL_ID`, `INSURER_SIM_URL`, `PAYMENTS_DB_PATH`, `PORT`.
- Rail cap: `RAIL_CAP_PAISE = 10_000_000` (₹1 lakh). Over the cap is 422 `AMOUNT_EXCEEDS_RAIL_CAP` in every mode.
- No outbound call of any kind before the gate token verifies and matches the body.
- TDD. One commit per task, plain commit messages, no co-author trailer, no mention of tooling. Never commit to `master`.
- `make test` and `make contracts-check` pass before a task is reported done. Owned paths: `services/payments/**` only (plus the checked-in vector copy inside it).

### Test-double decision: undici `MockAgent`, not nock

- The Pine SDKs and our own code take an injected `fetch`. We build it on the npm `undici` package and pass a `MockAgent` as `dispatcher`. No global patching, so no version clash between Node's bundled undici and the npm one (the known `MockAgent` versus global `fetch` mismatch is avoided by using undici's own `fetch`).
- `agent.disableNetConnect()` turns any un-intercepted request into a thrown error. A persistent catch-all interceptor with a counter (`spyOrigin`) proves "zero outbound requests" without relying on call-history APIs that differ across undici versions.
- Every "no outbound" test has a positive control in the same file (a valid token does reach the spy), so a dead spy cannot pass silently.
- Mock mode routes Pine UAT URLs to an in-process `FakePine` (the spike's proven technique) and everything else through the undici fetch.

## Rules resolved from the interfaces sheet and spike (differences from the S07 spec)

1. `exchangeGrantexCode` in the SDK cannot send `redirectUri`, so Grantex is called raw: `POST /v1/authorize`, `POST /v1/token`, `POST /v1/budget/allocate`.
2. Grantex rejects a specific `max_txn_paise:<n>` scope. `POST /consents` requests `mpp:payment:initiate` and `mpp:payment:max_txn_paise:*`. The per-payment cap is a Grantex budget allocation (`initialBudget = max_txn_paise`) plus the gate token.
3. `terms_binding` is always `"local"`.
4. `fallback_checkout`: `POST /mandates` is a no-op, `POST /payments/execute` returns 202 pending with `checkout_url`, and `GET /payments/:id` refreshes from the Pine order.
5. Receipt v2 (`checkout_url`, `failure_code`) may not be merged yet, so `src/types.ts` declares `PaymentReceipt = Receipt & {checkout_url?, failure_code?}`.

## File map

```
services/payments/package.json                  deps and scripts (modified)
services/payments/.gitignore                    evidence/, data/, .env
services/payments/vitest.config.ts              excludes *.sandbox.test.ts
services/payments/vitest.sandbox.config.ts      only *.sandbox.test.ts
services/payments/RUNBOOK.md                    live smoke runbook
services/payments/src/config.ts                 env -> Config, mode switch
services/payments/src/errors.ts                 AppError, envelope, handler
services/payments/src/ids.ts                    prefixed ULIDs
services/payments/src/http.ts                   undici-backed injectable fetch
services/payments/src/types.ts                  PaymentReceipt
services/payments/src/store.ts                  SQLite store
services/payments/src/gate.ts                   gate token verification
services/payments/src/grantex.ts                GrantexApi, HttpGrantex, MockGrantex
services/payments/src/consents.ts               ConsentService
services/payments/src/mandates.ts               MandateRail, MockMandates, NoopMandates, SandboxMandates
services/payments/src/payments.ts               PaymentService (gate, idempotency, polling)
services/payments/src/pine-http.ts              PineHttp (token cache, raw calls)
services/payments/src/insurer.ts                InsurerClient (POST /issue)
services/payments/src/webhook-signature.ts      Pine webhook HMAC
services/payments/src/evidence.ts               redaction and evidence writer
services/payments/src/rails/types.ts            PayRail, RailResult
services/payments/src/rails/p3p.ts              P3PPayRail (mock and sandbox)
services/payments/src/rails/checkout.ts         CheckoutPayRail
services/payments/src/mock/pine.ts             FakePine, routeToFake
services/payments/src/context.ts                dependency wiring
services/payments/src/server.ts, main.ts
services/payments/src/routes/{index,health,consents,mandates,payments,webhooks}.ts
services/payments/test/helpers/{env,token,fixtures,merchant,flow,app,mock-agent}.ts
services/payments/test/fixtures/gate_token_vectors.json   checked-in copy (S07.4)
services/payments/test/*.test.ts, test/sandbox/*.sandbox.test.ts
```

**Prerequisites:** S00 merged (contracts). S06.3 emits `fixtures/gate_token_vectors.json` (S07.4 says how to copy it, or generate it from the S06 branch, if it is not merged). S10 provides the real insurer-sim; until then tests use `test/helpers/merchant.ts`, a TypeScript port of the spike's `merchant.mjs`.

## Acceptance map (S07 §7 and interfaces sheet §4.2)

| # | Requirement | Vitest test (file: name) | Task |
|---|---|---|---|
| 1 | mock consent, mandate, execute succeeded; replay same receipt, one debit | `test/mock-flow.test.ts: AT1 ...` | S07.5a |
| 2 | invalid, tampered, expired token gives 403 and no outbound | `test/execute-gate.test.ts: AT2 ...` (3 cases + positive control) | S07.5a |
| 3 | amount in body differs from token gives 403 | `test/execute-gate.test.ts: AT3 ...` | S07.5a |
| 4 | merchant 409 `TERMS_HASH_MISMATCH` gives failed with code | `test/mock-flow.test.ts: AT4 ...` | S07.5a |
| 5 | amount over cap gives 422 | `test/mandates.test.ts: AT5 ...` | S07.3b |
| 6 | all 13 S06 gate-token vectors (`fixtures/gate_token_vectors.json`, incl. `expired_at_boundary`) | `test/gate.test.ts: AT6 ...` and `test/gate-vectors-sync.test.ts` | S07.4 |
| 7 | sandbox smoke `@sandbox` | `test/sandbox/*.sandbox.test.ts` | S07.7 |
| F1 | fallback: order only after valid token, 202 pending with `checkout_url` | `test/fallback.test.ts: F1 ...` | S07.6a |
| F2 | invalid token in fallback: no Pine call at all | `F2 ...` | S07.6a |
| F3 | same idempotency key: same receipt, one order | `F3 ...` | S07.6a |
| F4 | `PROCESSED` gives succeeded and `/issue` called exactly once across refreshes | `F4 ...` | S07.6b |
| F5 | `ATTEMPTED` or `CREATED` gives pending, no issue | `F5 ...` | S07.6a |
| F6 | `FAILED` or `CANCELLED` gives failed with Pine `error_detail.code` | `F6 ...` | S07.6a |
| F7 | fallback mandate no-op | `test/mandates.test.ts: F7 ...` | S07.6a |
| W | webhook signature (Pine docs vector) and refresh | `test/webhooks.test.ts` | S07.5c |

---

### Task S07.2a: Skeleton, config, mode switch, error envelope

**Files:**
- Modify: `services/payments/package.json`, `services/payments/src/server.ts`, `services/payments/src/main.ts`
- Create: `services/payments/.gitignore`, `vitest.config.ts`, `vitest.sandbox.config.ts`, `src/config.ts`, `src/errors.ts`, `src/ids.ts`, `src/http.ts`, `src/types.ts`, `src/context.ts`, `src/routes/index.ts`, `src/routes/health.ts`, `test/helpers/env.ts`, `test/config.test.ts`, `test/errors.test.ts`, `test/ids.test.ts`

**Interfaces:**
- Consumes: `@coverageos/contracts` types `Receipt`, `Mode`.
- Produces:
  - `loadConfig(env?) -> Config`, `RAIL_CAP_PAISE`, `PINE_UAT_BASE`.
  - `AppError(status, code, message, details)`, `installErrorHandler(app)`.
  - `newId(prefix, nowMs?)`.
  - `makeOutbound(dispatcher?) -> Fetch`, type `Fetch`.
  - `buildServer(over?) -> FastifyInstance`, `createContext(over?) -> AppContext`.
  - `PaymentReceipt`.

- [ ] **Step 1: Add dependencies and scripts**

Run:
```bash
cd services/payments
pnpm add better-sqlite3 undici p3p-client-sdk@1.3.0 p3p-server-sdk@1.3.0 @coverageos/contracts@workspace:*
pnpm add -D @types/better-sqlite3
```
Then set the scripts block in `package.json` to:
```json
"scripts": {
  "dev": "tsx watch src/main.ts",
  "test": "vitest run",
  "test:sandbox": "RUN_SANDBOX=1 vitest run --config vitest.sandbox.config.ts",
  "typecheck": "tsc --noEmit"
}
```

Create `.gitignore`:
```
evidence/
data/
.env
```
Create `vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: { include: ["test/**/*.test.ts"], exclude: ["**/*.sandbox.test.ts", "spike/**", "node_modules/**"] },
});
```
Create `vitest.sandbox.config.ts`:
```ts
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: { include: ["test/sandbox/**/*.sandbox.test.ts"], testTimeout: 600_000, hookTimeout: 60_000 },
});
```

- [ ] **Step 2: Write the failing tests**

`test/helpers/env.ts`:
```ts
import { loadConfig, type Config } from "../../src/config.js";

export const GATE_SECRET = "test-gate-secret-not-real";

export function testConfig(over: Record<string, string> = {}): Config {
  return loadConfig({ PINE_MODE: "mock", GATE_HMAC_SECRET: GATE_SECRET, PAYMENTS_DB_PATH: ":memory:", ...over });
}
```
`test/config.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { loadConfig, RAIL_CAP_PAISE } from "../src/config.js";

describe("config", () => {
  it("defaults to mock with a dev gate secret", () => {
    const c = loadConfig({});
    expect(c.mode).toBe("mock");
    expect(c.gateSecret.length).toBeGreaterThan(0);
    expect(c.pine.baseUrl).toBe("https://pluraluat.v2.pinepg.in");
  });
  it("rejects an unknown mode", () => {
    expect(() => loadConfig({ PINE_MODE: "nope" })).toThrow(/PINE_MODE/);
  });
  it("fallback_checkout lists missing env NAMES only", () => {
    let msg = "";
    try { loadConfig({ PINE_MODE: "fallback_checkout", PINE_CLIENT_ID: "SECRETVALUE" }); } catch (e) { msg = String(e); }
    expect(msg).toContain("PINE_CLIENT_SECRET");
    expect(msg).toContain("GRANTEX_API_KEY");
    expect(msg).toContain("GATE_HMAC_SECRET");
    expect(msg).not.toContain("SECRETVALUE");
  });
  it("accepts PINELABS_* aliases", () => {
    const c = loadConfig({
      PINE_MODE: "sandbox", PINELABS_CLIENT_ID: "a", PINELABS_CLIENT_SECRET: "b", PINELABS_MERCHANT_ID: "m",
      GRANTEX_API_KEY: "k", GRANTEX_AGENT_ID: "ag_1", GATE_HMAC_SECRET: "g", GRANTEX_REDIRECT_URI: "https://x.example/cb",
    });
    expect(c.pine.clientId).toBe("a");
    expect(c.pine.merchantId).toBe("m");
  });
  it("exposes the rail cap in paise", () => {
    expect(RAIL_CAP_PAISE).toBe(10_000_000);
  });
});
```
`test/errors.test.ts`:
```ts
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
```
`test/ids.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { newId } from "../src/ids.js";

describe("ids", () => {
  it("prefixed 26-char ULIDs that sort by time", () => {
    const a = newId("pay", 1_000_000_000_000);
    const b = newId("pay", 1_000_000_001_000);
    expect(a).toMatch(/^pay_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(a.slice(4, 14) < b.slice(4, 14)).toBe(true);
  });
});
```
Replace `test/health.test.ts`:
```ts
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
```

- [ ] **Step 3: Run and expect failure**

Run: `cd services/payments && pnpm test`
Expected: FAIL (cannot resolve `../src/config.js`, `errors.js`, `ids.js`).

- [ ] **Step 4: Implement**

`src/config.ts`:
```ts
import type { Mode } from "@coverageos/contracts";

export const RAIL_CAP_PAISE = 10_000_000;
export const PINE_UAT_BASE = "https://pluraluat.v2.pinepg.in";
const MODES: readonly Mode[] = ["mock", "fallback_checkout", "sandbox"];

export interface Config {
  mode: Mode;
  port: number;
  dbPath: string;
  gateSecret: string;
  insurerSimUrl: string;
  pine: {
    baseUrl: string; clientId: string; clientSecret: string; merchantId: string;
    webhookSecret: string; checkoutReturnUrl: string; testMobile: string;
  };
  grantex: { baseUrl: string; apiKey: string; agentId: string; redirectUri: string; principalId: string };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const pick = (...keys: string[]): string => {
    for (const k of keys) { const v = env[k]?.trim(); if (v) return v; }
    return "";
  };
  const mode = (pick("PINE_MODE") || "mock") as Mode;
  if (!MODES.includes(mode)) throw new Error(`PINE_MODE must be one of ${MODES.join(", ")}`);
  const mock = mode === "mock";
  const cfg: Config = {
    mode,
    port: Number(pick("PORT") || 8100),
    dbPath: pick("PAYMENTS_DB_PATH") || "data/payments.db",
    gateSecret: pick("GATE_HMAC_SECRET") || (mock ? "dev-only-gate-secret" : ""),
    insurerSimUrl: (pick("INSURER_SIM_URL") || "http://localhost:8200").replace(/\/$/, ""),
    pine: {
      baseUrl: (pick("PINE_BASE_URL") || PINE_UAT_BASE).replace(/\/$/, ""),
      clientId: pick("PINE_CLIENT_ID", "PINELABS_CLIENT_ID") || (mock ? "mock-client-id" : ""),
      clientSecret: pick("PINE_CLIENT_SECRET", "PINELABS_CLIENT_SECRET") || (mock ? "mock-client-secret" : ""),
      merchantId: pick("PINE_MERCHANT_ID", "PINELABS_MERCHANT_ID"),
      webhookSecret: pick("PINE_WEBHOOK_SECRET"),
      checkoutReturnUrl: pick("PINE_CHECKOUT_RETURN_URL") || "https://example.com/coverageos/checkout-return",
      testMobile: pick("PINE_TEST_MOBILE"),
    },
    grantex: {
      baseUrl: (pick("GRANTEX_BASE_URL") || "https://api.grantex.dev").replace(/\/$/, ""),
      apiKey: pick("GRANTEX_API_KEY"),
      agentId: pick("GRANTEX_AGENT_ID"),
      redirectUri: pick("GRANTEX_REDIRECT_URI") || (mock ? "https://payments.invalid/grantex/callback" : ""),
      principalId: pick("GRANTEX_PRINCIPAL_ID") || "coverageos-spike-user",
    },
  };
  if (!mock) {
    const missing: string[] = [];
    if (!cfg.pine.clientId) missing.push("PINE_CLIENT_ID");
    if (!cfg.pine.clientSecret) missing.push("PINE_CLIENT_SECRET");
    if (!cfg.grantex.apiKey) missing.push("GRANTEX_API_KEY");
    if (!cfg.grantex.agentId) missing.push("GRANTEX_AGENT_ID");
    if (!cfg.grantex.redirectUri) missing.push("GRANTEX_REDIRECT_URI");
    if (!cfg.gateSecret) missing.push("GATE_HMAC_SECRET");
    if (mode === "sandbox" && !cfg.pine.merchantId) missing.push("PINE_MERCHANT_ID");
    if (missing.length) throw new Error(`Missing env for PINE_MODE=${mode}: ${missing.join(", ")}`);
  }
  return cfg;
}
```
`src/errors.ts`:
```ts
import type { FastifyInstance } from "fastify";

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) { super(message); }
}

export const envelope = (code: string, message: string, details: Record<string, unknown> = {}) =>
  ({ error: { code, message, details } });

export function installErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError) return reply.status(err.status).send(envelope(err.code, err.message, err.details));
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return reply.status(status).send(envelope("INVALID_REQUEST", err.message));
    return reply.status(500).send(envelope("INTERNAL_ERROR", "unexpected error"));
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send(envelope("NOT_FOUND", "route not found")));
}
```
`src/ids.ts`:
```ts
import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function ulid(nowMs: number = Date.now()): string {
  let t = nowMs;
  let ts = "";
  for (let i = 0; i < 10; i++) { ts = ALPHABET[t % 32]! + ts; t = Math.floor(t / 32); }
  const rnd = randomBytes(16);
  let r = "";
  for (let i = 0; i < 16; i++) r += ALPHABET[rnd[i]! % 32]!;
  return ts + r;
}

export const newId = (prefix: "con" | "mnd" | "pay", nowMs?: number): string => `${prefix}_${ulid(nowMs)}`;
```
`src/http.ts`:
```ts
import { fetch as undiciFetch, type Dispatcher } from "undici";

export type Fetch = typeof globalThis.fetch;

/** The single outbound seam. Tests pass an undici MockAgent as `dispatcher`. */
export function makeOutbound(dispatcher?: Dispatcher, timeoutMs = 15_000): Fetch {
  return ((input: unknown, init: Record<string, unknown> = {}) =>
    undiciFetch(input as never, {
      signal: AbortSignal.timeout(timeoutMs),
      ...init,
      ...(dispatcher ? { dispatcher } : {}),
    } as never)) as unknown as Fetch;
}
```
`src/types.ts`:
```ts
import type { Receipt } from "@coverageos/contracts";

/** Receipt v2. Collapses to `Receipt` once contracts PR #1 (checkout_url, failure_code) is merged. */
export type PaymentReceipt = Receipt & { checkout_url?: string | null; failure_code?: string | null };
```
`src/context.ts`:
```ts
import { loadConfig, type Config } from "./config.js";
import { makeOutbound, type Fetch } from "./http.js";

export interface AppContext {
  config: Config;
  fetch: Fetch;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  pineReachable: () => Promise<boolean>;
}

export type ContextOverrides = Partial<Pick<AppContext, "config" | "fetch" | "now" | "sleep">>;

export function createContext(over: ContextOverrides = {}): AppContext {
  const config = over.config ?? loadConfig();
  return {
    config,
    fetch: over.fetch ?? makeOutbound(),
    now: over.now ?? Date.now,
    sleep: over.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    pineReachable: async () => config.mode === "mock",
  };
}
```
`src/routes/health.ts`:
```ts
import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context.js";

export function registerHealth(app: FastifyInstance, ctx: AppContext): void {
  app.get("/health", async () => ({ ok: true, mode: ctx.config.mode, pine_reachable: await ctx.pineReachable() }));
}
```
`src/routes/index.ts`:
```ts
import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context.js";
import { registerHealth } from "./health.js";

export function registerRoutes(app: FastifyInstance, ctx: AppContext): void {
  registerHealth(app, ctx);
}
```
`src/server.ts`:
```ts
import Fastify, { type FastifyInstance } from "fastify";
import { createContext, type ContextOverrides } from "./context.js";
import { installErrorHandler } from "./errors.js";
import { registerRoutes } from "./routes/index.js";

export function buildServer(over: ContextOverrides = {}): FastifyInstance {
  const ctx = createContext(over);
  const app = Fastify({ logger: false });
  installErrorHandler(app);
  registerRoutes(app, ctx);
  return app;
}
```
`src/main.ts`:
```ts
import { loadConfig } from "./config.js";
import { buildServer } from "./server.js";

const config = loadConfig();
await buildServer({ config }).listen({ port: config.port, host: "127.0.0.1" });
```

- [ ] **Step 5: Run and expect pass**

Run: `cd services/payments && pnpm test && pnpm typecheck`
Expected: PASS (all four files). If `tsc` rejects an SDK or contracts import, fix only the import or cast.

- [ ] **Step 6: Commit**

```bash
git add services/payments pnpm-lock.yaml
git commit -m "feat(S07.2): payments skeleton with config, mode switch, error envelope and injectable outbound fetch"
```

---

### Task S07.2b: SQLite store

**Files:**
- Create: `services/payments/src/store.ts`, `services/payments/test/store.test.ts`
- Modify: `services/payments/src/context.ts`

**Interfaces:**
- Consumes: `Config.dbPath`, `PaymentReceipt`.
- Produces: `Store` with `insertConsent/getConsent/getConsentByState/updateConsent`, `insertMandate/getMandate/updateMandate/activeMandateForApproval`, `insertPayment/getPayment/getPaymentByKey/findPayment/updatePayment/claimIssue`, `toReceipt(row)`. Row types `ConsentRow`, `MandateRow`, `PaymentRow`. `AppContext.store`.

- [ ] **Step 1: Write the failing test**

`test/store.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { Store, type PaymentRow } from "../src/store.js";

const pay = (over: Partial<PaymentRow> = {}): PaymentRow => ({
  payment_id: "pay_1", approval_id: "apr_1", idempotency_key: "k1", fingerprint: "f", quote_ref: "Q1",
  pay_url: "http://x/v1/quotes/Q1/pay", terms_hash: "sha256:" + "a".repeat(64), amount_paise: 100, mode: "mock",
  status: "pending", p3p_receipt: null, pine_order_id: null, checkout_url: null, failure_code: null,
  issue_state: "none", created_at: 1_000, updated_at: 1_000, ...over,
});

describe("store", () => {
  it("round-trips a payment and enforces unique idempotency keys", () => {
    const s = new Store(":memory:");
    s.insertPayment(pay());
    expect(s.getPaymentByKey("k1")?.payment_id).toBe("pay_1");
    expect(() => s.insertPayment(pay({ payment_id: "pay_2" }))).toThrow(/UNIQUE/);
    s.updatePayment("pay_1", { status: "succeeded", pine_order_id: "o1", updated_at: 2_000 });
    expect(s.getPayment("pay_1")).toMatchObject({ status: "succeeded", pine_order_id: "o1" });
    expect(s.findPayment({ order_id: "o1" })?.payment_id).toBe("pay_1");
    expect(s.findPayment({ ref: "Q1" })?.payment_id).toBe("pay_1");
  });
  it("claimIssue succeeds exactly once", () => {
    const s = new Store(":memory:");
    s.insertPayment(pay());
    expect(s.claimIssue("pay_1")).toBe(true);
    expect(s.claimIssue("pay_1")).toBe(false);
  });
  it("maps a row to a Receipt with ISO created_at", () => {
    const s = new Store(":memory:");
    const r = s.toReceipt(pay({ checkout_url: "https://c/x", failure_code: null }));
    expect(r).toEqual({
      payment_id: "pay_1", amount_paise: 100, created_at: "1970-01-01T00:00:01.000Z", mode: "mock", status: "pending",
      p3p_receipt: null, pine_order_id: null, checkout_url: "https://c/x", failure_code: null,
    });
  });
  it("stores consents and mandates and finds the active mandate", () => {
    const s = new Store(":memory:");
    s.insertConsent({
      consent_id: "con_1", approval_id: "apr_1", terms_hash: "h", max_txn_paise: 5, expires_at: "2027-01-01T00:00:00Z",
      return_url: "http://r", status: "pending", terms_binding: "local", provider_ref: "req", state: "st",
      grant_id: null, grant_token: null, created_at: 1,
    });
    s.insertMandate({ mandate_id: "mnd_1", approval_id: "apr_1", consent_id: "con_1", amount_paise: 5, rail: "UPI_OTM", status: "pending", provider_ref: "ref", created_at: 1 });
    expect(s.activeMandateForApproval("apr_1")).toBeUndefined();
    s.updateMandate("mnd_1", { status: "active" });
    expect(s.activeMandateForApproval("apr_1")?.mandate_id).toBe("mnd_1");
    expect(s.getConsentByState("st")?.consent_id).toBe("con_1");
  });
  it("has no PII columns", () => {
    const s = new Store(":memory:");
    const cols = s.allColumnNames().join(" ");
    expect(cols).not.toMatch(/mobile|phone|vpa|email|card|pan|name/);
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `pnpm test test/store.test.ts`
Expected: FAIL (cannot resolve `../src/store.js`).

- [ ] **Step 3: Implement**

`src/store.ts`:
```ts
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Mode } from "@coverageos/contracts";
import type { PaymentReceipt } from "./types.js";

export type ConsentStatus = "pending" | "granted" | "denied" | "expired";
export type MandateStatus = "pending" | "active" | "failed" | "expired";
export type PaymentStatus = "succeeded" | "pending" | "failed";
export type IssueState = "none" | "issuing" | "done" | "rejected";

export interface ConsentRow {
  consent_id: string; approval_id: string; terms_hash: string; max_txn_paise: number; expires_at: string;
  return_url: string; status: ConsentStatus; terms_binding: "local"; provider_ref: string; state: string;
  grant_id: string | null; grant_token: string | null; created_at: number;
}
export interface MandateRow {
  mandate_id: string; approval_id: string; consent_id: string; amount_paise: number; rail: string;
  status: MandateStatus; provider_ref: string | null; created_at: number;
}
export interface PaymentRow {
  payment_id: string; approval_id: string; idempotency_key: string; fingerprint: string; quote_ref: string;
  pay_url: string; terms_hash: string; amount_paise: number; mode: Mode; status: PaymentStatus;
  p3p_receipt: string | null; pine_order_id: string | null; checkout_url: string | null; failure_code: string | null;
  issue_state: IssueState; created_at: number; updated_at: number;
}

const DDL = `
CREATE TABLE IF NOT EXISTS consents (
  consent_id TEXT PRIMARY KEY, approval_id TEXT NOT NULL, terms_hash TEXT NOT NULL, max_txn_paise INTEGER NOT NULL,
  expires_at TEXT NOT NULL, return_url TEXT NOT NULL, status TEXT NOT NULL, terms_binding TEXT NOT NULL,
  provider_ref TEXT NOT NULL, state TEXT NOT NULL UNIQUE, grant_id TEXT, grant_token TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mandates (
  mandate_id TEXT PRIMARY KEY, approval_id TEXT NOT NULL, consent_id TEXT NOT NULL REFERENCES consents(consent_id),
  amount_paise INTEGER NOT NULL, rail TEXT NOT NULL, status TEXT NOT NULL, provider_ref TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS payments (
  payment_id TEXT PRIMARY KEY, approval_id TEXT NOT NULL, idempotency_key TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL,
  quote_ref TEXT NOT NULL, pay_url TEXT NOT NULL, terms_hash TEXT NOT NULL, amount_paise INTEGER NOT NULL, mode TEXT NOT NULL,
  status TEXT NOT NULL, p3p_receipt TEXT, pine_order_id TEXT, checkout_url TEXT, failure_code TEXT,
  issue_state TEXT NOT NULL DEFAULT 'none', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
`;

export class Store {
  private db: Database.Database;
  private cols = new Map<string, Set<string>>();

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.db.exec(DDL);
    for (const t of ["consents", "mandates", "payments"]) {
      const rows = this.db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[];
      this.cols.set(t, new Set(rows.map((r) => r.name)));
    }
  }

  allColumnNames(): string[] { return [...this.cols.values()].flatMap((s) => [...s]); }

  private insert(table: string, row: object): void {
    const keys = Object.keys(row);
    this.assertCols(table, keys);
    this.db.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((k) => "@" + k).join(",")})`).run(row);
  }
  private patch(table: string, pk: string, id: string, patch: object): void {
    const keys = Object.keys(patch);
    if (!keys.length) return;
    this.assertCols(table, keys);
    this.db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k}=@${k}`).join(",")} WHERE ${pk}=@__id`).run({ ...patch, __id: id });
  }
  private assertCols(table: string, keys: string[]): void {
    const known = this.cols.get(table)!;
    for (const k of keys) if (!known.has(k)) throw new Error(`unknown column ${table}.${k}`);
  }

  insertConsent(r: ConsentRow): void { this.insert("consents", r); }
  getConsent(id: string): ConsentRow | undefined { return this.db.prepare("SELECT * FROM consents WHERE consent_id=?").get(id) as ConsentRow | undefined; }
  getConsentByState(state: string): ConsentRow | undefined { return this.db.prepare("SELECT * FROM consents WHERE state=?").get(state) as ConsentRow | undefined; }
  updateConsent(id: string, p: Partial<ConsentRow>): void { this.patch("consents", "consent_id", id, p); }

  insertMandate(r: MandateRow): void { this.insert("mandates", r); }
  getMandate(id: string): MandateRow | undefined { return this.db.prepare("SELECT * FROM mandates WHERE mandate_id=?").get(id) as MandateRow | undefined; }
  updateMandate(id: string, p: Partial<MandateRow>): void { this.patch("mandates", "mandate_id", id, p); }
  activeMandateForApproval(approvalId: string): MandateRow | undefined {
    return this.db.prepare("SELECT * FROM mandates WHERE approval_id=? AND status='active' ORDER BY created_at DESC LIMIT 1").get(approvalId) as MandateRow | undefined;
  }

  insertPayment(r: PaymentRow): void { this.insert("payments", r); }
  getPayment(id: string): PaymentRow | undefined { return this.db.prepare("SELECT * FROM payments WHERE payment_id=?").get(id) as PaymentRow | undefined; }
  getPaymentByKey(key: string): PaymentRow | undefined { return this.db.prepare("SELECT * FROM payments WHERE idempotency_key=?").get(key) as PaymentRow | undefined; }
  /** Webhook lookup: Pine order id, or a merchant reference (payment_id in checkout, quote_ref in P3P). */
  findPayment(q: { order_id?: string; ref?: string }): PaymentRow | undefined {
    return this.db.prepare(
      "SELECT * FROM payments WHERE (@o IS NOT NULL AND pine_order_id=@o) OR (@r IS NOT NULL AND (payment_id=@r OR quote_ref=@r)) ORDER BY created_at DESC LIMIT 1",
    ).get({ o: q.order_id ?? null, r: q.ref ?? null }) as PaymentRow | undefined;
  }
  updatePayment(id: string, p: Partial<PaymentRow>): void { this.patch("payments", "payment_id", id, p); }
  /** Atomically moves issue_state none -> issuing. True for exactly one caller. */
  claimIssue(id: string): boolean {
    return this.db.prepare("UPDATE payments SET issue_state='issuing' WHERE payment_id=? AND issue_state='none'").run(id).changes === 1;
  }

  toReceipt(p: PaymentRow): PaymentReceipt {
    return {
      payment_id: p.payment_id, amount_paise: p.amount_paise, created_at: new Date(p.created_at).toISOString(),
      mode: p.mode, status: p.status, p3p_receipt: p.p3p_receipt, pine_order_id: p.pine_order_id,
      checkout_url: p.checkout_url, failure_code: p.failure_code,
    };
  }
}
```
In `src/context.ts` add `import { Store } from "./store.js";`, add `store: Store;` to `AppContext`, add `"store"` to the `Pick` in `ContextOverrides`, and add `store: over.store ?? new Store(config.dbPath),` to the returned object.

- [ ] **Step 4: Run and expect pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/payments
git commit -m "feat(S07.2): SQLite store for consents, mandates and payments without PII"
```

---

### Task S07.2c: Mock Pine, Grantex interface with mock and HTTP implementations

**Files:**
- Create: `src/mock/pine.ts`, `src/grantex.ts`, `test/helpers/mock-agent.ts`, `test/mock-pine.test.ts`, `test/grantex.test.ts`
- Modify: `src/context.ts`

**Interfaces:**
- Consumes: `Fetch`, `Config`, `AppError`.
- Produces:
  - `createFakePine() -> FakePine {fetch, calls, debitMode: "success"|"pending", debitStatuses: string[]}`.
  - `routeToFake(fake, next, baseUrl) -> Fetch`.
  - `GrantexApi {authorize, exchange, allocateBudget}`, `HttpGrantex`, `MockGrantex`.
  - Test helper `spyOrigin(agent, origin)`.
  - `AppContext.fake`, `AppContext.grantex`.

- [ ] **Step 1: Write the failing tests**

`test/helpers/mock-agent.ts`:
```ts
import { MockAgent } from "undici";
import { makeOutbound, type Fetch } from "../../src/http.js";

/** MockAgent that rejects every un-intercepted request. */
export function strictAgent(): MockAgent {
  const agent = new MockAgent();
  agent.disableNetConnect();
  return agent;
}

/** Persistent catch-all interceptor that counts requests. */
export function spyOrigin(agent: MockAgent, origin: string, status = 500) {
  let count = 0;
  agent.get(origin).intercept({ path: /.*/, method: /.*/ })
    .reply(() => { count += 1; return { statusCode: status, data: "" }; }).persist();
  return { count: () => count };
}

export const fetchVia = (agent: MockAgent): Fetch => makeOutbound(agent);
```
`test/mock-pine.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { createFakePine, routeToFake } from "../src/mock/pine.js";

const BASE = "https://pluraluat.v2.pinepg.in";

describe("FakePine", () => {
  it("serves auth, token and debit and records calls", async () => {
    const fp = createFakePine();
    const auth = await fp.fetch(`${BASE}/api/auth/v1/token`, { method: "POST", body: "{}" });
    expect((await auth.json()).access_token).toBeTruthy();
    const tok = await fp.fetch(`${BASE}/mpp/v1/token`, {
      method: "POST", body: JSON.stringify({ challenge_id: "ch_abcdefghijklmnop", payment_method: "OTM", payment_amount: { value: 5, currency: "INR" } }),
    });
    expect(tok.status).toBe(200);
    const deb = await fp.fetch(`${BASE}/mpp/v1/debit`, {
      method: "POST", body: JSON.stringify({ merchant_order_reference: "Q1", payment_amount: { value: 5, currency: "INR" }, payment_method: "OTM" }),
    });
    expect(deb.status).toBe(200);
    expect(fp.calls.map((c) => c.path)).toEqual(["/api/auth/v1/token", "/mpp/v1/token", "/mpp/v1/debit"]);
  });
  it("debitMode pending returns 202 and GET debit walks the status list", async () => {
    const fp = createFakePine();
    fp.debitMode = "pending";
    fp.debitStatuses = ["PENDING", "SUCCESS"];
    const deb = await fp.fetch(`${BASE}/mpp/v1/debit`, { method: "POST", body: JSON.stringify({ merchant_order_reference: "Q1", payment_amount: { value: 5, currency: "INR" } }) });
    expect(deb.status).toBe(202);
    const s1 = await (await fp.fetch(`${BASE}/mpp/v1/debit/Q1`)).json();
    const s2 = await (await fp.fetch(`${BASE}/mpp/v1/debit/Q1`)).json();
    const s3 = await (await fp.fetch(`${BASE}/mpp/v1/debit/Q1`)).json();
    expect([s1.status, s2.status, s3.status]).toEqual(["PENDING", "SUCCESS", "SUCCESS"]);
  });
  it("routeToFake sends only Pine URLs to the fake", async () => {
    const fp = createFakePine();
    let nextUrl = "";
    const next = (async (u: unknown) => { nextUrl = String(u); return new Response("ok"); }) as typeof fetch;
    const f = routeToFake(fp, next, BASE);
    await f(`${BASE}/api/auth/v1/token`, { method: "POST", body: "{}" });
    await f("http://127.0.0.1:1/x");
    expect(fp.calls).toHaveLength(1);
    expect(nextUrl).toBe("http://127.0.0.1:1/x");
  });
});
```
`test/grantex.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { HttpGrantex, MockGrantex } from "../src/grantex.js";
import { fetchVia, strictAgent } from "./helpers/mock-agent.js";
import { AppError } from "../src/errors.js";

const cfg = { baseUrl: "https://api.grantex.dev", apiKey: "gx-key-not-real", agentId: "ag_test", redirectUri: "https://x.example/cb", principalId: "p1" };

describe("HttpGrantex (raw API, per spike findings)", () => {
  it("authorize sends the wildcard cap scope, redirectUri and a 32+ char state", async () => {
    const agent = strictAgent();
    let sent: any;
    agent.get(cfg.baseUrl).intercept({ path: "/v1/authorize", method: "POST" })
      .reply((o) => { sent = JSON.parse(String(o.body)); return { statusCode: 201, data: { authRequestId: "req_1", consentUrl: "https://grantex.dev/consent?req=req_1" } }; });
    const g = new HttpGrantex(cfg, fetchVia(agent));
    const state = "s".repeat(43);
    const r = await g.authorize({ principalId: "p1", scopes: ["mpp:payment:initiate", "mpp:payment:max_txn_paise:*"], redirectUri: cfg.redirectUri, state, expiresIn: "24h" });
    expect(r).toEqual({ authRequestId: "req_1", consentUrl: "https://grantex.dev/consent?req=req_1" });
    expect(sent).toMatchObject({ agentId: "ag_test", principalId: "p1", redirectUri: cfg.redirectUri, state });
    expect(sent.scopes).toContain("mpp:payment:max_txn_paise:*");
  });
  it("exchange uses raw POST /v1/token with redirectUri", async () => {
    const agent = strictAgent();
    let sent: any;
    agent.get(cfg.baseUrl).intercept({ path: "/v1/token", method: "POST" })
      .reply((o) => { sent = JSON.parse(String(o.body)); return { statusCode: 200, data: { grantToken: "jwt.a.b", grantId: "grnt_1" } }; });
    const r = await new HttpGrantex(cfg, fetchVia(agent)).exchange({ code: "c1", redirectUri: cfg.redirectUri });
    expect(r).toEqual({ grantToken: "jwt.a.b", grantId: "grnt_1" });
    expect(sent).toEqual({ code: "c1", agentId: "ag_test", redirectUri: cfg.redirectUri });
  });
  it("allocateBudget posts paise and INR", async () => {
    const agent = strictAgent();
    let sent: any;
    agent.get(cfg.baseUrl).intercept({ path: "/v1/budget/allocate", method: "POST" })
      .reply((o) => { sent = JSON.parse(String(o.body)); return { statusCode: 201, data: { remainingBudget: 5 } }; });
    await new HttpGrantex(cfg, fetchVia(agent)).allocateBudget({ grantId: "grnt_1", initialBudget: 2_450_000 });
    expect(sent).toEqual({ grantId: "grnt_1", initialBudget: 2_450_000, currency: "INR" });
  });
  it("maps upstream errors without leaking body or key", async () => {
    const agent = strictAgent();
    agent.get(cfg.baseUrl).intercept({ path: "/v1/authorize", method: "POST" })
      .reply(400, { code: "INVALID_SCOPE", message: "Requested scopes exceed the Agent registration gx-key-not-real" });
    const err = await new HttpGrantex(cfg, fetchVia(agent))
      .authorize({ principalId: "p", scopes: [], redirectUri: cfg.redirectUri, state: "s".repeat(40), expiresIn: "24h" })
      .catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(502);
    expect(err.details).toEqual({ upstream_status: 400, upstream_code: "INVALID_SCOPE" });
    expect(JSON.stringify(err.details)).not.toContain("gx-key");
  });
});

describe("MockGrantex", () => {
  it("is deterministic and offline", async () => {
    const g = new MockGrantex();
    const a = await g.authorize({ principalId: "p", scopes: [], redirectUri: "https://x", state: "abcdefgh".repeat(5), expiresIn: "24h" });
    expect(a.consentUrl).toContain(a.authRequestId);
    expect(await g.exchange({ code: "mock-code", redirectUri: "https://x" })).toEqual({ grantToken: "mock.grant.jwt", grantId: "grnt_mock" });
    await expect(g.allocateBudget({ grantId: "grnt_mock", initialBudget: 1 })).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `pnpm test test/mock-pine.test.ts test/grantex.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement**

`src/mock/pine.ts` (fake shapes copied from `spike/local-402-proof.mjs`; response shapes for `/mpp/v1/*` are inferred from the SDK parsers, so this fake is a stand-in until the live OTM path works):
```ts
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
```
`src/grantex.ts`:
```ts
import type { Config } from "./config.js";
import { AppError } from "./errors.js";
import type { Fetch } from "./http.js";

export interface GrantexApi {
  authorize(i: { principalId: string; scopes: string[]; redirectUri: string; state: string; expiresIn: string }): Promise<{ authRequestId: string; consentUrl: string }>;
  exchange(i: { code: string; redirectUri: string }): Promise<{ grantToken: string; grantId: string }>;
  allocateBudget(i: { grantId: string; initialBudget: number }): Promise<void>;
}

export class HttpGrantex implements GrantexApi {
  constructor(private cfg: Config["grantex"], private fetch: Fetch) {}

  private async call(path: string, body: unknown): Promise<any> {
    const res = await this.fetch(this.cfg.baseUrl + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.apiKey}`, "Content-Type": "application/json", "User-Agent": "coverageos-payments" },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as any;
    if (!res.ok) {
      throw new AppError(502, "GRANTEX_ERROR", "Grantex request failed", { upstream_status: res.status, upstream_code: json?.code ?? null });
    }
    return json;
  }

  async authorize(i: Parameters<GrantexApi["authorize"]>[0]) {
    const j = await this.call("/v1/authorize", { agentId: this.cfg.agentId, ...i });
    return { authRequestId: String(j.authRequestId), consentUrl: String(j.consentUrl) };
  }
  async exchange(i: Parameters<GrantexApi["exchange"]>[0]) {
    // The P3P SDK's exchangeGrantexCode cannot send redirectUri (REDIRECT_URI_MISMATCH), so use the raw API.
    const j = await this.call("/v1/token", { code: i.code, agentId: this.cfg.agentId, redirectUri: i.redirectUri });
    return { grantToken: String(j.grantToken), grantId: String(j.grantId) };
  }
  async allocateBudget(i: Parameters<GrantexApi["allocateBudget"]>[0]) {
    await this.call("/v1/budget/allocate", { grantId: i.grantId, initialBudget: i.initialBudget, currency: "INR" });
  }
}

export class MockGrantex implements GrantexApi {
  async authorize(i: Parameters<GrantexApi["authorize"]>[0]) {
    const id = `mock_${i.state.slice(0, 8)}`;
    return { authRequestId: id, consentUrl: `http://localhost:8100/mock-consent/${id}` };
  }
  async exchange() { return { grantToken: "mock.grant.jwt", grantId: "grnt_mock" }; }
  async allocateBudget() { /* nothing to allocate offline */ }
}
```
In `src/context.ts` add imports (`createFakePine`, `routeToFake`, `FakePine`; `HttpGrantex`, `MockGrantex`, `GrantexApi`), add fields `fake: FakePine | null; grantex: GrantexApi; railFetch: Fetch;` to `AppContext`, add `"fake"` to the override `Pick`, and inside `createContext`:
```ts
  const outbound = over.fetch ?? makeOutbound();
  const fake = config.mode === "mock" ? (over.fake ?? createFakePine()) : null;
  const railFetch = fake ? routeToFake(fake, outbound, config.pine.baseUrl) : outbound;
  const grantex = config.mode === "mock" ? new MockGrantex() : new HttpGrantex(config.grantex, outbound);
```
and return `fetch: outbound, fake, railFetch, grantex`. (`Pick` type: `Partial<Pick<AppContext, "config"|"fetch"|"now"|"sleep"|"store"|"fake">>`.)

- [ ] **Step 4: Run and expect pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/payments
git commit -m "feat(S07.2): mock Pine, Grantex interface with raw HTTP and mock implementations"
```

---

### Task S07.4: Gate-token verification against the S06 vectors

**Files:**
- Create: `src/gate.ts`, `test/helpers/token.ts`, `test/helpers/fixtures.ts`, `test/helpers/vectors.ts`, `test/gate.test.ts`, `test/gate-vectors-sync.test.ts`, `test/fixtures/gate_token_vectors.json`

**Interfaces:**
- Consumes: interfaces sheet §4.3 and S06 Task S06.3 (`build_vectors`); `canonicalJson` from `@coverageos/contracts` (test helper only).
- Produces:
  - `verifyGateToken(token, {secret, nowS}) -> GateVerdict`, where `GateVerdict = {valid: true, payload: GatePayload} | {valid: false, reason: "expired" | "bad_signature" | "malformed"}`. Pure, never throws for bad input, secret and current time are parameters.
  - `GatePayload {approval_id, terms_hash, quote_ref, amount_paise, exp}`. Test helper `mintGateToken(payload, secret?)`.

**Vector file (owned by S06.3).** `fixtures/gate_token_vectors.json` is a JSON list of 13 cases `{name, token, verify_secret, now_s, expect}`. `expect` is `{valid: true, payload: {approval_id, terms_hash, quote_ref, amount_paise, exp}}` or `{valid: false, reason: "expired" | "bad_signature" | "malformed"}`. `exp` is Unix seconds, and `now_s >= exp` means expired (case `expired_at_boundary`). Token format: `base64url(canonical_json(payload)) + "." + base64url(HMAC_SHA256(secret, base64url(canonical_json(payload))))`.

Getting the checked-in copy (never reimplement the generator here):
1. If `fixtures/gate_token_vectors.json` is on your base branch: `cp fixtures/gate_token_vectors.json services/payments/test/fixtures/`.
2. Otherwise, from the S06 branch checkout: `cd services/core && uv run python -m app.gate.token_vectors` (writes `fixtures/gate_token_vectors.json`), then copy the file as in 1.
3. Commit the copy. `gate-vectors-sync.test.ts` fails if it ever differs from the root file once both exist, so regenerate and re-copy whenever S06.3 changes.

Verification order (must reproduce S06's reasons, including the `malformed_payload_not_json` case whose signature belongs to a different body): (1) exactly two non-empty parts, else `malformed`; (2) payload decodes to JSON with the five typed fields (non-empty strings, integer `amount_paise >= 0`, integer `exp`), else `malformed`; (3) signature must be canonical base64url, else `malformed`; (4) constant-time HMAC compare, else `bad_signature`; (5) `nowS >= exp` gives `expired`.

- [ ] **Step 1: Copy the vectors**

Run the copy from the options above, then check: `node -e "const v=require('./services/payments/test/fixtures/gate_token_vectors.json');console.log(v.length)"` prints `13`.

- [ ] **Step 2: Write the failing tests**

`test/helpers/token.ts`:
```ts
import { createHmac } from "node:crypto";
import { canonicalJson } from "@coverageos/contracts";
import type { GatePayload } from "../../src/gate.js";
import { GATE_SECRET } from "./env.js";

export function mintGateToken(p: GatePayload, secret: string = GATE_SECRET): string {
  const body = Buffer.from(canonicalJson(p), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}
```
`test/helpers/vectors.ts`:
```ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type VectorExpect =
  | { valid: true; payload: { approval_id: string; terms_hash: string; quote_ref: string; amount_paise: number; exp: number } }
  | { valid: false; reason: "expired" | "bad_signature" | "malformed" };
export interface GateVector { name: string; token: string; verify_secret: string; now_s: number; expect: VectorExpect }

const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
export const LOCAL_COPY = here("../fixtures/gate_token_vectors.json");
export const ROOT_FILE = here("../../../../fixtures/gate_token_vectors.json");
export const loadVectors = (path: string = LOCAL_COPY): GateVector[] => JSON.parse(readFileSync(path, "utf8"));
```
`test/gate.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { verifyGateToken } from "../src/gate.js";
import { loadVectors } from "./helpers/vectors.js";
import { mintGateToken } from "./helpers/token.js";

const vectors = loadVectors();

describe("AT6 gate token verification matches the S06 (Python) vectors", () => {
  it("covers the 13 S06 cases including the expiry boundary", () => {
    expect(vectors).toHaveLength(13);
    const names = vectors.map((v) => v.name);
    for (const n of ["valid", "expired_at_boundary", "tampered_amount", "wrong_secret", "malformed_payload_not_json"]) expect(names).toContain(n);
  });
  for (const v of vectors) {
    it(`vector: ${v.name}`, () => {
      expect(verifyGateToken(v.token, { secret: v.verify_secret, nowS: v.now_s })).toEqual(v.expect);
    });
  }
});

describe("verifyGateToken edge cases", () => {
  const p = { approval_id: "apr_1", terms_hash: "sha256:" + "a".repeat(64), quote_ref: "Q1", amount_paise: 100, exp: 2_000 };
  it("accepts a TS-minted token until exp and rejects at exp", () => {
    const t = mintGateToken(p, "s");
    expect(verifyGateToken(t, { secret: "s", nowS: 1_999 })).toEqual({ valid: true, payload: p });
    expect(verifyGateToken(t, { secret: "s", nowS: 2_000 })).toEqual({ valid: false, reason: "expired" });
  });
  it("non-canonical signature and wrong field types are malformed", () => {
    expect(verifyGateToken(mintGateToken(p, "s") + "=", { secret: "s", nowS: 1 })).toEqual({ valid: false, reason: "malformed" });
    expect(verifyGateToken(mintGateToken({ ...p, amount_paise: 1.5 }, "s"), { secret: "s", nowS: 1 })).toEqual({ valid: false, reason: "malformed" });
  });
  it("never throws on garbage", () => {
    for (const t of ["", ".", "a.b", "....", "\u0000.\u0000"]) expect(verifyGateToken(t, { secret: "s", nowS: 1 }).valid).toBe(false);
  });
});
```
`test/gate-vectors-sync.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { loadVectors, LOCAL_COPY, ROOT_FILE } from "./helpers/vectors.js";

describe("checked-in gate vectors stay identical to S06's fixtures/gate_token_vectors.json", () => {
  it("matches the root file when it exists", (ctx) => {
    if (!existsSync(ROOT_FILE)) {
      console.warn("fixtures/gate_token_vectors.json is not on this branch yet: the local copy is the S06 branch output");
      ctx.skip();
    }
    expect(loadVectors(LOCAL_COPY)).toEqual(loadVectors(ROOT_FILE));
  });
});
```
`test/helpers/fixtures.ts`:
```ts
import { termsHash } from "@coverageos/contracts";

export const TERMS_HASH = termsHash({ fixture: "final-terms-v1" });
export const OTHER_HASH = termsHash({ fixture: "final-terms-MUTATED" });
export const QUOTE_REF = "Q-DEMO-1";
export const AMOUNT = 2_450_000; // Rs 24,500, inside the UAT success band
```

- [ ] **Step 3: Run and expect failure**

Run: `pnpm test test/gate.test.ts`
Expected: FAIL (cannot resolve `../src/gate.js`).

- [ ] **Step 4: Implement**

`src/gate.ts`:
```ts
import { createHmac, timingSafeEqual } from "node:crypto";

export interface GatePayload { approval_id: string; terms_hash: string; quote_ref: string; amount_paise: number; exp: number }
export type GateReason = "expired" | "bad_signature" | "malformed";
export type GateVerdict = { valid: true; payload: GatePayload } | { valid: false; reason: GateReason };

const bad = (reason: GateReason): GateVerdict => ({ valid: false, reason });
const nonEmpty = (x: unknown): x is string => typeof x === "string" && x.length > 0;

/** token = b64url(canonical_json(payload)) + "." + b64url(HMAC_SHA256(secret, b64url(canonical_json(payload)))); exp is Unix seconds. */
export function verifyGateToken(token: string, opts: { secret: string; nowS: number }): GateVerdict {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return bad("malformed");
  const [body, sig] = parts as [string, string];
  let p: any;
  try { p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return bad("malformed"); }
  const shaped = p && typeof p === "object" && nonEmpty(p.approval_id) && nonEmpty(p.terms_hash) && nonEmpty(p.quote_ref)
    && Number.isInteger(p.amount_paise) && p.amount_paise >= 0 && Number.isInteger(p.exp);
  if (!shaped) return bad("malformed");
  const presented = Buffer.from(sig, "base64url");
  if (presented.toString("base64url") !== sig) return bad("malformed");
  const expected = createHmac("sha256", opts.secret).update(body).digest();
  if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) return bad("bad_signature");
  if (opts.nowS >= p.exp) return bad("expired");
  return { valid: true, payload: { approval_id: p.approval_id, terms_hash: p.terms_hash, quote_ref: p.quote_ref, amount_paise: p.amount_paise, exp: p.exp } };
}
```

- [ ] **Step 5: Run and expect pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS (all 13 vectors, the sync test passes or is skipped with a warning).

- [ ] **Step 6: Commit**

```bash
git add services/payments
git commit -m "feat(S07.4): gate-token verification checked against the S06 vectors with a sync test"
```

---

### Task S07.3a: Consents (mock auto-grant, Grantex callback, terms binding local)

**Files:**
- Create: `src/consents.ts`, `src/routes/consents.ts`, `test/helpers/clock.ts`, `test/consents.test.ts`
- Modify: `src/context.ts`, `src/routes/index.ts`

**Interfaces:**
- Consumes: `GrantexApi`, `Store`, `Config`, `AppError`, `newId`.
- Produces:
  - `ConsentService.create(input) -> {row, consent_url}`, `.get(id) -> ConsentRow` (settles pending consents), `.grantWithCode(id, code)`, `.handleCallback({state, code?, error?}) -> ConsentRow`.
  - HTTP: `POST /consents` (201 `{consent_id, consent_url, status:"pending", terms_binding:"local"}`), `GET /consents/:id`, `GET /grantex/callback?code&state` (302 to `return_url`), `POST /consents/:id/exchange {code}` (manual fallback when no HTTPS tunnel exists).
  - `AppContext.consents`.
  - Test helper `makeClock(startIso)`.

Behaviour:
- Mock: the consent auto-grants once `now - created_at >= 1000` ms (evaluated lazily on `GET`, so no timers).
- Real Grantex (`fallback_checkout` and `sandbox`): granted only after the callback or manual exchange. On grant we exchange the code and allocate a Grantex budget of `max_txn_paise`. This is the cap, since a specific scope is rejected.
- A pending consent past `expires_at` reports `expired`.

- [ ] **Step 1: Write the failing tests**

`test/helpers/clock.ts`:
```ts
export function makeClock(startIso = "2026-09-25T10:00:00Z") {
  let t = Date.parse(startIso);
  return {
    now: () => t,
    advance: (ms: number) => { t += ms; },
    sleep: async (ms: number) => { t += ms; },
  };
}
```
`test/consents.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { buildServer } from "../src/server.js";
import { testConfig } from "./helpers/env.js";
import { makeClock } from "./helpers/clock.js";
import { fetchVia, strictAgent } from "./helpers/mock-agent.js";
import { TERMS_HASH } from "./helpers/fixtures.js";

const body = (over: object = {}) => ({
  approval_id: "apr_1", max_txn_paise: 2_450_000, terms_hash: TERMS_HASH,
  expires_at: "2026-09-26T10:00:00Z", return_url: "http://localhost:3000/pay/return", ...over,
});

describe("consents (mock)", () => {
  it("creates a pending consent with local terms binding, then auto-grants after 1 s", async () => {
    const clock = makeClock();
    const app = buildServer({ config: testConfig(), now: clock.now, sleep: clock.sleep });
    const r = await app.inject({ method: "POST", url: "/consents", payload: body() });
    expect(r.statusCode).toBe(201);
    const c = r.json();
    expect(c).toMatchObject({ status: "pending", terms_binding: "local" });
    expect(c.consent_id).toMatch(/^con_/);
    expect(c.consent_url).toContain("http");
    let g = await app.inject({ url: `/consents/${c.consent_id}` });
    expect(g.json()).toEqual({ consent_id: c.consent_id, status: "pending", terms_binding: "local" });
    clock.advance(1_000);
    g = await app.inject({ url: `/consents/${c.consent_id}` });
    expect(g.json().status).toBe("granted");
  });
  it("reports expired and 404s unknown ids", async () => {
    const clock = makeClock();
    const app = buildServer({ config: testConfig(), now: clock.now });
    const c = (await app.inject({ method: "POST", url: "/consents", payload: body({ expires_at: "2026-09-25T10:00:00.500Z" }) })).json();
    clock.advance(600);
    expect((await app.inject({ url: `/consents/${c.consent_id}` })).json().status).toBe("expired");
    expect((await app.inject({ url: "/consents/con_missing" })).statusCode).toBe(404);
  });
  it("validates the body (terms_hash format, integer paise, future expiry)", async () => {
    const app = buildServer({ config: testConfig() });
    for (const bad of [{ terms_hash: "abc" }, { max_txn_paise: 12.5 }, { max_txn_paise: 0 }, { expires_at: "2020-01-01T00:00:00Z" }]) {
      const r = await app.inject({ method: "POST", url: "/consents", payload: body(bad) });
      expect([400, 422]).toContain(r.statusCode);
      expect(r.json().error.code).toMatch(/INVALID_REQUEST|CONSENT_EXPIRES_IN_PAST/);
    }
  });
});

describe("consents (real Grantex via MockAgent)", () => {
  const env = {
    PINE_MODE: "fallback_checkout", PINE_CLIENT_ID: "id", PINE_CLIENT_SECRET: "sec", GRANTEX_API_KEY: "gx", GRANTEX_AGENT_ID: "ag_1",
    GRANTEX_REDIRECT_URI: "https://payments.example/grantex/callback",
  };
  function setup() {
    const agent = strictAgent();
    const pool = agent.get("https://api.grantex.dev");
    const sent: Record<string, any> = {};
    pool.intercept({ path: "/v1/authorize", method: "POST" }).reply((o) => { sent.authorize = JSON.parse(String(o.body)); return { statusCode: 201, data: { authRequestId: "req_1", consentUrl: "https://grantex.dev/consent?req=req_1" } }; });
    pool.intercept({ path: "/v1/token", method: "POST" }).reply((o) => { sent.token = JSON.parse(String(o.body)); return { statusCode: 200, data: { grantToken: "jwt.x.y", grantId: "grnt_9" } }; });
    pool.intercept({ path: "/v1/budget/allocate", method: "POST" }).reply((o) => { sent.budget = JSON.parse(String(o.body)); return { statusCode: 201, data: {} }; });
    const clock = makeClock();
    const app = buildServer({ config: testConfig(env), fetch: fetchVia(agent), now: clock.now });
    return { app, sent };
  }
  it("stays pending until the callback, then exchanges the code and allocates the cap as budget", async () => {
    const { app, sent } = setup();
    const c = (await app.inject({ method: "POST", url: "/consents", payload: body() })).json();
    expect(c.consent_url).toBe("https://grantex.dev/consent?req=req_1");
    expect(sent.authorize.scopes).toEqual(["mpp:payment:initiate", "mpp:payment:max_txn_paise:*"]);
    expect(sent.authorize.state.length).toBeGreaterThanOrEqual(32);
    expect((await app.inject({ url: `/consents/${c.consent_id}` })).json().status).toBe("pending");
    const cb = await app.inject({ url: `/grantex/callback?code=abc&state=${encodeURIComponent(sent.authorize.state)}` });
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe("http://localhost:3000/pay/return");
    expect(sent.token).toEqual({ code: "abc", agentId: "ag_1", redirectUri: env.GRANTEX_REDIRECT_URI });
    expect(sent.budget).toEqual({ grantId: "grnt_9", initialBudget: 2_450_000, currency: "INR" });
    expect((await app.inject({ url: `/consents/${c.consent_id}` })).json().status).toBe("granted");
  });
  it("callback with error=access_denied marks denied; unknown state is 404", async () => {
    const { app, sent } = setup();
    const c = (await app.inject({ method: "POST", url: "/consents", payload: body() })).json();
    expect((await app.inject({ url: "/grantex/callback?code=x&state=nope" })).statusCode).toBe(404);
    await app.inject({ url: `/grantex/callback?error=access_denied&state=${encodeURIComponent(sent.authorize.state)}` });
    expect((await app.inject({ url: `/consents/${c.consent_id}` })).json().status).toBe("denied");
  });
  it("manual exchange works when no HTTPS tunnel is available", async () => {
    const { app } = setup();
    const c = (await app.inject({ method: "POST", url: "/consents", payload: body() })).json();
    const r = await app.inject({ method: "POST", url: `/consents/${c.consent_id}/exchange`, payload: { code: "abc" } });
    expect(r.statusCode).toBe(200);
    expect(r.json().status).toBe("granted");
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `pnpm test test/consents.test.ts`
Expected: FAIL (404 on `/consents`, no route).

- [ ] **Step 3: Implement**

`src/consents.ts`:
```ts
import { randomBytes } from "node:crypto";
import type { Config } from "./config.js";
import { AppError } from "./errors.js";
import type { GrantexApi } from "./grantex.js";
import { newId } from "./ids.js";
import type { ConsentRow, Store } from "./store.js";

export const CONSENT_SCOPES = ["mpp:payment:initiate", "mpp:payment:max_txn_paise:*"];
const MOCK_AUTO_GRANT_MS = 1_000;

export interface CreateConsentInput { approval_id: string; max_txn_paise: number; terms_hash: string; expires_at: string; return_url: string }

export class ConsentService {
  constructor(private d: { config: Config; store: Store; grantex: GrantexApi; now: () => number }) {}

  async create(i: CreateConsentInput): Promise<{ row: ConsentRow; consent_url: string }> {
    const exp = Date.parse(i.expires_at);
    if (Number.isNaN(exp) || exp <= this.d.now()) throw new AppError(422, "CONSENT_EXPIRES_IN_PAST", "expires_at must be in the future");
    const state = randomBytes(32).toString("base64url");
    const auth = await this.d.grantex.authorize({
      principalId: this.d.config.grantex.principalId, scopes: CONSENT_SCOPES,
      redirectUri: this.d.config.grantex.redirectUri, state, expiresIn: "24h",
    });
    const row: ConsentRow = {
      consent_id: newId("con", this.d.now()), approval_id: i.approval_id, terms_hash: i.terms_hash, max_txn_paise: i.max_txn_paise,
      expires_at: i.expires_at, return_url: i.return_url, status: "pending", terms_binding: "local",
      provider_ref: auth.authRequestId, state, grant_id: null, grant_token: null, created_at: this.d.now(),
    };
    this.d.store.insertConsent(row);
    return { row, consent_url: auth.consentUrl };
  }

  async get(id: string): Promise<ConsentRow> {
    const c = this.d.store.getConsent(id);
    if (!c) throw new AppError(404, "CONSENT_NOT_FOUND", "consent not found");
    if (c.status !== "pending") return c;
    if (Date.parse(c.expires_at) <= this.d.now()) return this.set(c, { status: "expired" });
    if (this.d.config.mode === "mock" && this.d.now() - c.created_at >= MOCK_AUTO_GRANT_MS) return this.grantWithCode(id, "mock-code");
    return c;
  }

  async grantWithCode(id: string, code: string): Promise<ConsentRow> {
    const c = this.d.store.getConsent(id);
    if (!c) throw new AppError(404, "CONSENT_NOT_FOUND", "consent not found");
    if (c.status === "granted") return c;
    if (c.status !== "pending") throw new AppError(409, "CONSENT_NOT_PENDING", `consent is ${c.status}`);
    const g = await this.d.grantex.exchange({ code, redirectUri: this.d.config.grantex.redirectUri });
    await this.d.grantex.allocateBudget({ grantId: g.grantId, initialBudget: c.max_txn_paise });
    return this.set(c, { status: "granted", grant_id: g.grantId, grant_token: g.grantToken });
  }

  async handleCallback(q: { state: string; code?: string; error?: string }): Promise<ConsentRow> {
    const c = this.d.store.getConsentByState(q.state);
    if (!c) throw new AppError(404, "INVALID_STATE", "unknown consent state");
    if (q.error || !q.code) return this.set(c, { status: "denied" });
    return this.grantWithCode(c.consent_id, q.code);
  }

  private set(c: ConsentRow, patch: Partial<ConsentRow>): ConsentRow {
    this.d.store.updateConsent(c.consent_id, patch);
    return { ...c, ...patch };
  }
}
```
`src/routes/consents.ts`:
```ts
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

  app.post("/consents/:id/exchange", { schema: { body: { type: "object", required: ["code"], properties: { code: { type: "string", minLength: 1 } } } } },
    async (req) => view(await ctx.consents.grantWithCode((req.params as { id: string }).id, (req.body as { code: string }).code)));

  app.get("/grantex/callback", async (req, reply) => {
    const q = req.query as { state?: string; code?: string; error?: string };
    const c = await ctx.consents.handleCallback({ state: q.state ?? "", code: q.code, error: q.error });
    return reply.redirect(c.return_url, 302);
  });
}
```
In `src/context.ts`: import `ConsentService`, add `consents: ConsentService` to `AppContext`, and after `grantex` is built add `const consents = new ConsentService({ config, store, grantex, now });` (define `store` and `now` as consts above the return) and return `consents`. In `src/routes/index.ts` add `import { registerConsents } from "./consents.js";` and `registerConsents(app, ctx);`.

- [ ] **Step 4: Run and expect pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/payments
git commit -m "feat(S07.3): consents with mock auto-grant, Grantex callback exchange and budget cap"
```

---

### Task S07.3b: Mandates (mock UPI OTM, no-op checkout, rail cap 422)

**Files:**
- Create: `src/mandates.ts`, `src/routes/mandates.ts`, `test/helpers/flow.ts`, `test/mandates.test.ts`
- Modify: `src/context.ts`, `src/routes/index.ts`

**Interfaces:**
- Consumes: `ConsentService`, `Store`, `RAIL_CAP_PAISE`.
- Produces:
  - `MandateRail {create({approval_id, consent, amount_paise}) -> MandateCreated; get(id) -> MandateState}`, `MockMandates`, `NoopMandates`.
  - HTTP `POST /mandates` (201), `GET /mandates/:id`.
  - `AppContext.mandates`.
  - Test helper `createConsent(app, clock, approval_id)`, `readyApproval(app, clock, approval_id)`.

Check order in `POST /mandates`: (1) amount over cap gives 422 `AMOUNT_EXCEEDS_RAIL_CAP` (all modes), (2) consent exists (404), belongs to the approval (409 `CONSENT_APPROVAL_MISMATCH`), is granted (409 `CONSENT_NOT_GRANTED`), (3) amount within the consent cap (422 `AMOUNT_EXCEEDS_CONSENT`), (4) rail creates.

- [ ] **Step 1: Write the failing tests**

`test/helpers/flow.ts`:
```ts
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
```
`test/mandates.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { buildServer } from "../src/server.js";
import { testConfig } from "./helpers/env.js";
import { makeClock } from "./helpers/clock.js";
import { createConsent } from "./helpers/flow.js";
import { AMOUNT } from "./helpers/fixtures.js";

function setup(env: Record<string, string> = {}) {
  const clock = makeClock();
  return { clock, app: buildServer({ config: testConfig(env), now: clock.now, sleep: clock.sleep }) };
}
const post = (app: ReturnType<typeof setup>["app"], payload: object) => app.inject({ method: "POST", url: "/mandates", payload });

describe("mandates (mock)", () => {
  it("creates a pending OTM mandate that goes active after 2 s", async () => {
    const { app, clock } = setup();
    const c = await createConsent(app, "apr_1");
    clock.advance(1_000);
    const r = await post(app, { approval_id: "apr_1", consent_id: c.consent_id, amount_paise: AMOUNT });
    expect(r.statusCode).toBe(201);
    const m = r.json();
    expect(m).toMatchObject({ rail: "UPI_OTM", status: "pending" });
    expect(m.mandate_id).toMatch(/^mnd_/);
    expect(typeof m.deep_link).toBe("string");
    expect(typeof m.qr_png_base64).toBe("string");
    expect((await app.inject({ url: `/mandates/${m.mandate_id}` })).json()).toEqual({ mandate_id: m.mandate_id, status: "pending", amount_paise: AMOUNT });
    clock.advance(2_000);
    expect((await app.inject({ url: `/mandates/${m.mandate_id}` })).json().status).toBe("active");
  });
  it("AT5: amount over the rail cap is 422 AMOUNT_EXCEEDS_RAIL_CAP", async () => {
    const { app } = setup();
    const c = await createConsent(app, "apr_1", { max_txn_paise: 20_000_000 });
    const r = await post(app, { approval_id: "apr_1", consent_id: c.consent_id, amount_paise: 10_000_001 });
    expect(r.statusCode).toBe(422);
    expect(r.json().error.code).toBe("AMOUNT_EXCEEDS_RAIL_CAP");
    const ok = await (async () => { const { app: a2, clock } = setup(); const c2 = await createConsent(a2, "apr_2", { max_txn_paise: 10_000_000 }); clock.advance(1_000); return post(a2, { approval_id: "apr_2", consent_id: c2.consent_id, amount_paise: 10_000_000 }); })();
    expect(ok.statusCode).toBe(201);
  });
  it("rejects an ungranted consent, a foreign consent and an amount above the consent cap", async () => {
    const { app, clock } = setup();
    const c = await createConsent(app, "apr_1");
    expect((await post(app, { approval_id: "apr_1", consent_id: c.consent_id, amount_paise: AMOUNT })).json().error.code).toBe("CONSENT_NOT_GRANTED");
    clock.advance(1_000);
    expect((await post(app, { approval_id: "apr_OTHER", consent_id: c.consent_id, amount_paise: AMOUNT })).json().error.code).toBe("CONSENT_APPROVAL_MISMATCH");
    expect((await post(app, { approval_id: "apr_1", consent_id: c.consent_id, amount_paise: AMOUNT + 1 })).json().error.code).toBe("AMOUNT_EXCEEDS_CONSENT");
    expect((await post(app, { approval_id: "apr_1", consent_id: "con_missing", amount_paise: 1 })).statusCode).toBe(404);
  });
});

describe("mandates (fallback_checkout)", () => {
  const env = {
    PINE_MODE: "fallback_checkout", PINE_CLIENT_ID: "id", PINE_CLIENT_SECRET: "sec", GRANTEX_API_KEY: "gx", GRANTEX_AGENT_ID: "ag_1",
    GRANTEX_REDIRECT_URI: "https://payments.example/grantex/callback",
  };
  it("F7: POST /mandates is a no-op returning the CHECKOUT rail, and the cap still applies", async () => {
    // Consent is seeded straight into the store so no Grantex call is needed.
    const { Store } = await import("../src/store.js");
    const store = new Store(":memory:");
    const clock = makeClock();
    store.insertConsent({
      consent_id: "con_1", approval_id: "apr_1", terms_hash: "h", max_txn_paise: 20_000_000, expires_at: "2026-09-26T10:00:00Z",
      return_url: "http://r", status: "granted", terms_binding: "local", provider_ref: "r", state: "s", grant_id: "g", grant_token: "t", created_at: 1,
    });
    const app = buildServer({ config: testConfig(env), store, now: clock.now });
    const r = await post(app, { approval_id: "apr_1", consent_id: "con_1", amount_paise: AMOUNT });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ mandate_id: "checkout", rail: "CHECKOUT", status: "active" });
    expect((await app.inject({ url: "/mandates/checkout" })).json()).toEqual({ mandate_id: "checkout", status: "active", amount_paise: null });
    const over = await post(app, { approval_id: "apr_1", consent_id: "con_1", amount_paise: 10_000_001 });
    expect(over.json().error.code).toBe("AMOUNT_EXCEEDS_RAIL_CAP");
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `pnpm test test/mandates.test.ts`
Expected: FAIL (404 on `/mandates`).

- [ ] **Step 3: Implement**

`src/mandates.ts`:
```ts
import { AppError } from "./errors.js";
import { newId } from "./ids.js";
import type { ConsentRow, MandateStatus, Store } from "./store.js";

export interface MandateCreated { mandate_id: string; rail: string; status: MandateStatus; deep_link?: string; qr_png_base64?: string | null }
export interface MandateState { mandate_id: string; status: MandateStatus; amount_paise: number | null }

export interface MandateRail {
  create(i: { approval_id: string; consent: ConsentRow; amount_paise: number }): Promise<MandateCreated>;
  get(id: string): Promise<MandateState>;
}

const MOCK_ACTIVE_MS = 2_000;
// 1x1 transparent PNG stand-in for the QR image in mock mode.
const MOCK_QR_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

export class MockMandates implements MandateRail {
  constructor(private d: { store: Store; now: () => number }) {}
  async create(i: { approval_id: string; consent: ConsentRow; amount_paise: number }): Promise<MandateCreated> {
    const id = newId("mnd", this.d.now());
    this.d.store.insertMandate({
      mandate_id: id, approval_id: i.approval_id, consent_id: i.consent.consent_id, amount_paise: i.amount_paise,
      rail: "UPI_OTM", status: "pending", provider_ref: `mock_sub_${id}`, created_at: this.d.now(),
    });
    return { mandate_id: id, rail: "UPI_OTM", status: "pending", deep_link: `upi://mandate?mock=1&ref=${id}`, qr_png_base64: MOCK_QR_PNG };
  }
  async get(id: string): Promise<MandateState> {
    const m = this.d.store.getMandate(id);
    if (!m) throw new AppError(404, "MANDATE_NOT_FOUND", "mandate not found");
    if (m.status === "pending" && this.d.now() - m.created_at >= MOCK_ACTIVE_MS) {
      this.d.store.updateMandate(id, { status: "active" });
      return { mandate_id: id, status: "active", amount_paise: m.amount_paise };
    }
    return { mandate_id: id, status: m.status, amount_paise: m.amount_paise };
  }
}

/** fallback_checkout: there is no mandate, the customer pays at checkout after the gate says MATCHED. */
export class NoopMandates implements MandateRail {
  async create(): Promise<MandateCreated> { return { mandate_id: "checkout", rail: "CHECKOUT", status: "active" }; }
  async get(): Promise<MandateState> { return { mandate_id: "checkout", status: "active", amount_paise: null }; }
}
```
`src/routes/mandates.ts`:
```ts
import type { FastifyInstance } from "fastify";
import { RAIL_CAP_PAISE } from "../config.js";
import type { AppContext } from "../context.js";
import { AppError } from "../errors.js";

export function registerMandates(app: FastifyInstance, ctx: AppContext): void {
  app.post("/mandates", {
    schema: { body: {
      type: "object", additionalProperties: false, required: ["approval_id", "consent_id", "amount_paise"],
      properties: { approval_id: { type: "string", minLength: 1 }, consent_id: { type: "string", minLength: 1 }, amount_paise: { type: "integer", minimum: 1 } },
    } },
  }, async (req, reply) => {
    const b = req.body as { approval_id: string; consent_id: string; amount_paise: number };
    if (b.amount_paise > RAIL_CAP_PAISE) {
      throw new AppError(422, "AMOUNT_EXCEEDS_RAIL_CAP", "amount exceeds the rail cap", { cap_paise: RAIL_CAP_PAISE });
    }
    const consent = await ctx.consents.get(b.consent_id);
    if (consent.approval_id !== b.approval_id) throw new AppError(409, "CONSENT_APPROVAL_MISMATCH", "consent belongs to another approval");
    if (consent.status !== "granted") throw new AppError(409, "CONSENT_NOT_GRANTED", `consent is ${consent.status}`);
    if (b.amount_paise > consent.max_txn_paise) throw new AppError(422, "AMOUNT_EXCEEDS_CONSENT", "amount exceeds the consented maximum");
    const m = await ctx.mandates.create({ approval_id: b.approval_id, consent, amount_paise: b.amount_paise });
    return reply.status(201).send(m);
  });

  app.get("/mandates/:id", async (req) => ctx.mandates.get((req.params as { id: string }).id));
}
```
`src/context.ts`: import `MockMandates`, `NoopMandates`, `MandateRail`; add `mandates: MandateRail` to `AppContext`; in `createContext` add
```ts
  const mandates: MandateRail = config.mode === "fallback_checkout" ? new NoopMandates() : new MockMandates({ store, now });
```
(Task S07.7a replaces the `sandbox` branch with `SandboxMandates`.) Return `mandates`. In `src/routes/index.ts` register `registerMandates(app, ctx)`.

- [ ] **Step 4: Run and expect pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/payments
git commit -m "feat(S07.3): mandates with mock OTM, checkout no-op and the rail cap"
```

---

### Task S07.5a: Execute flow, mock mode P3P 402 cycle, gate checks, idempotency

**Files:**
- Create: `src/rails/types.ts`, `src/rails/p3p.ts`, `src/payments.ts`, `src/routes/payments.ts`, `test/helpers/merchant.ts`, `test/helpers/app.ts`, `test/mock-flow.test.ts`, `test/execute-gate.test.ts`
- Modify: `src/context.ts`, `src/routes/index.ts`

**Interfaces:**
- Consumes: `verifyGateToken(token, {secret, nowS})`, `Store`, `PineLabsOnlineClient` and `decodeReceipt` (p3p-client-sdk), `PaymentMethod` (p3p-server-sdk), `routeToFake`, `mintGateToken`.
- Produces:
  - `PayRail {needsMandate; execute({payment, mandate, grantToken}) -> RailResult; ping()}`, `RailResult`.
  - `P3PPayRail` (modes `mock` and `sandbox`).
  - `PaymentService.execute(body) -> {status: 200|202, receipt}`.
  - HTTP `POST /payments/execute`.
  - `committedTermsHash(challenge)`: the agent refuses a challenge whose signed `resource` does not commit to the approved `terms_hash` (spike §3.3; the merchant, i.e. insurer-sim S10, must build `resource = /v1/quotes/<ref>/pay?terms_hash=<hash>`).
  - Test helpers `startTestMerchant`, `makeHarness`.

Execute order (nothing outbound before step 4):
1. Body schema. 2. Verify gate token, then each of `approval_id`, `terms_hash`, `quote_ref`, `amount_paise` must equal the body, else 403 `GATE_TOKEN_INVALID`. 3. `pay_url` must be on the insurer-sim origin with path `/v1/quotes/<quote_ref>/pay`, else 422 `PAY_URL_NOT_ALLOWED` (SSRF guard); amount over the rail cap gives 422. 4. Idempotency: same key and same fingerprint returns the stored receipt, a different fingerprint is 409 `IDEMPOTENCY_CONFLICT`. 5. P3P rails need an active mandate for the approval, else 409 `MANDATE_NOT_ACTIVE`. 6. Insert the payment row (before any await, so duplicates hit the unique key), call the rail, store the result.

- [ ] **Step 1: Write the test helpers**

`test/helpers/merchant.ts` (TypeScript port of the spike's `merchant.mjs`; the challenge `resource` carries `terms_hash`):
```ts
import http from "node:http";
import { Amount, ChargeOptions, PaymentGateway, PaymentMethod, decidePayment } from "p3p-server-sdk";
import type { Fetch } from "../../src/http.js";
import { PINE_UAT_BASE } from "../../src/config.js";

export interface TestQuote { quote_ref: string; premium_paise: number; terms_hash: string }

export async function startTestMerchant(opts: { quote: TestQuote; pineFetch: Fetch }) {
  const { quote } = opts;
  const state = { hits: 0, decisions: [] as string[] };
  const config: any = {
    clientId: "mock-client-id", clientSecret: "mock-client-secret", env: PINE_UAT_BASE, realm: PINE_UAT_BASE,
    paymentGateway: PaymentGateway.PineLabsOnline, availablePaymentMethods: [PaymentMethod.OTM], maxRetries: 0, fetch: opts.pineFetch,
  };
  const server = http.createServer(async (req, res) => {
    state.hits += 1;
    const m = req.url?.match(/^\/v1\/quotes\/([^/]+)\/pay$/);
    if (req.method !== "POST" || !m || m[1] !== quote.quote_ref) { res.writeHead(404).end(); return; }
    if (req.headers["x-coverageos-terms-hash"] !== quote.terms_hash) {
      res.writeHead(409, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "TERMS_HASH_MISMATCH" }));
      return;
    }
    try {
      const decision: any = await decidePayment({
        credentialHeader: req.headers["p3p-credential"] as string | undefined,
        grantexTokenHeader: req.headers["x-grantex-token"] as string | undefined,
        config,
        chargeOptions: new ChargeOptions(
          new Amount(quote.premium_paise, "INR"),
          `/v1/quotes/${quote.quote_ref}/pay?terms_hash=${quote.terms_hash}`,
          "CoverageOS renewal premium",
          quote.quote_ref,
        ),
      });
      state.decisions.push(decision.action);
      if (decision.action !== "proceed") { res.writeHead(decision.status, decision.headers); res.end(JSON.stringify(decision.problemDetails ?? {})); return; }
      res.writeHead(200, { "content-type": "application/json", ...decision.headers });
      res.end(JSON.stringify({ issuance: { simulated_policy_ref: `SIM-${quote.quote_ref}`, premium_paise: quote.premium_paise } }));
    } catch (err) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "MERCHANT_ERROR" }));
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { origin, payUrl: `${origin}/v1/quotes/${quote.quote_ref}/pay`, state, close: () => new Promise<void>((r) => server.close(() => r())) };
}
```
`test/helpers/app.ts`:
```ts
import type { FastifyInstance } from "fastify";
import type { MockAgent } from "undici";
import { buildServer } from "../../src/server.js";
import { makeOutbound } from "../../src/http.js";
import { createFakePine, type FakePine } from "../../src/mock/pine.js";
import { testConfig } from "./env.js";
import { makeClock } from "./clock.js";
import { startTestMerchant } from "./merchant.js";
import { strictAgent, spyOrigin } from "./mock-agent.js";
import { mintGateToken } from "./token.js";
import { AMOUNT, OTHER_HASH, QUOTE_REF, TERMS_HASH } from "./fixtures.js";

export interface Harness {
  app: FastifyInstance; clock: ReturnType<typeof makeClock>; fake: FakePine; payUrl: string;
  merchantHits: () => number; insurerSpy?: { count: () => number }; agent: MockAgent; close: () => Promise<void>;
  execBody: (o?: Partial<Record<string, unknown>>) => Record<string, unknown>;
  token: (over?: object, secret?: string) => string;
}

/** spy=true: pay_url points at http://insurer.test, a MockAgent origin that only counts requests (no real merchant). */
export async function makeHarness(o: { spy?: boolean; merchantTermsHash?: string } = {}): Promise<Harness> {
  const fake = createFakePine();
  const clock = makeClock();
  const agent = strictAgent();
  let merchant: Awaited<ReturnType<typeof startTestMerchant>> | undefined;
  let origin = "http://insurer.test";
  let insurerSpy: { count: () => number } | undefined;
  if (o.spy) {
    insurerSpy = spyOrigin(agent, origin);
  } else {
    merchant = await startTestMerchant({ quote: { quote_ref: QUOTE_REF, premium_paise: AMOUNT, terms_hash: o.merchantTermsHash ?? TERMS_HASH }, pineFetch: fake.fetch });
    origin = merchant.origin;
    agent.enableNetConnect(/^127\.0\.0\.1/);
  }
  const app = buildServer({ config: testConfig({ INSURER_SIM_URL: origin }), fetch: makeOutbound(agent), fake, now: clock.now, sleep: clock.sleep });
  const payUrl = `${origin}/v1/quotes/${QUOTE_REF}/pay`;
  const claims = () => ({ approval_id: "apr_1", terms_hash: TERMS_HASH, quote_ref: QUOTE_REF, amount_paise: AMOUNT, exp: Math.floor(clock.now() / 1000) + 120 });
  return {
    app, clock, fake, payUrl, agent, insurerSpy, merchantHits: () => merchant?.state.hits ?? 0,
    close: async () => { await merchant?.close(); await agent.close(); },
    token: (over = {}, secret?) => mintGateToken({ ...claims(), ...over }, secret),
    execBody(over = {}) {
      return { approval_id: "apr_1", gate_token: mintGateToken(claims()), quote_ref: QUOTE_REF, pay_url: payUrl, amount_paise: AMOUNT, terms_hash: TERMS_HASH, idempotency_key: "idem-1", ...over };
    },
  };
}
export { OTHER_HASH };
```

- [ ] **Step 2: Write the failing tests**

`test/mock-flow.test.ts`:
```ts
import { describe, it, expect, afterEach } from "vitest";
import { makeHarness, type Harness } from "./helpers/app.js";
import { readyApproval } from "./helpers/flow.js";
import { AMOUNT, OTHER_HASH } from "./helpers/fixtures.js";

let h: Harness;
afterEach(async () => { await h.close(); });
const exec = (body: object) => h.app.inject({ method: "POST", url: "/payments/execute", payload: body });
const debits = () => h.fake.calls.filter((c) => c.method === "POST" && c.path === "/mpp/v1/debit").length;

describe("mock mode P3P 402 cycle", () => {
  it("AT1: consent -> mandate -> execute succeeds; replay returns the same receipt with one debit", async () => {
    h = await makeHarness();
    await readyApproval(h.app, h.clock, "apr_1");
    const r1 = await exec(h.execBody());
    expect(r1.statusCode).toBe(200);
    expect(r1.json()).toMatchObject({ status: "succeeded", mode: "mock", amount_paise: AMOUNT, failure_code: null });
    expect(r1.json().payment_id).toMatch(/^pay_/);
    expect(typeof r1.json().p3p_receipt).toBe("string");
    expect(debits()).toBe(1);
    const r2 = await exec(h.execBody());
    expect(r2.statusCode).toBe(200);
    expect(r2.json()).toEqual(r1.json());
    expect(debits()).toBe(1);
  });
  it("same idempotency key with different content is 409 IDEMPOTENCY_CONFLICT", async () => {
    h = await makeHarness();
    await readyApproval(h.app, h.clock, "apr_1");
    await exec(h.execBody());
    const r = await exec(h.execBody({ pay_url: h.payUrl + "?x=1" }));
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe("IDEMPOTENCY_CONFLICT");
  });
  it("without an active mandate: 409 MANDATE_NOT_ACTIVE and nothing outbound", async () => {
    h = await makeHarness();
    const r = await exec(h.execBody());
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe("MANDATE_NOT_ACTIVE");
    expect(h.merchantHits()).toBe(0);
    expect(h.fake.calls).toHaveLength(0);
  });
  it("AT4: merchant 409 TERMS_HASH_MISMATCH gives a failed receipt with the code surfaced and no debit", async () => {
    h = await makeHarness({ merchantTermsHash: OTHER_HASH });
    await readyApproval(h.app, h.clock, "apr_1");
    const r = await exec(h.execBody());
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ status: "failed", failure_code: "TERMS_HASH_MISMATCH", p3p_receipt: null });
    expect(debits()).toBe(0);
  });
  it("rejects a pay_url off the insurer-sim origin or for another quote (SSRF guard)", async () => {
    h = await makeHarness();
    await readyApproval(h.app, h.clock, "apr_1");
    for (const pay_url of ["http://evil.example/v1/quotes/Q-DEMO-1/pay", h.payUrl.replace("Q-DEMO-1", "Q-OTHER")]) {
      const r = await exec(h.execBody({ pay_url }));
      expect(r.statusCode).toBe(422);
      expect(r.json().error.code).toBe("PAY_URL_NOT_ALLOWED");
    }
    expect(h.merchantHits()).toBe(0);
  });
});
```
`test/execute-gate.test.ts`:
```ts
import { describe, it, expect, afterEach } from "vitest";
import { makeHarness, type Harness } from "./helpers/app.js";
import { readyApproval } from "./helpers/flow.js";
import { AMOUNT, OTHER_HASH } from "./helpers/fixtures.js";

let h: Harness;
afterEach(async () => { await h.close(); });
const exec = (body: object) => h.app.inject({ method: "POST", url: "/payments/execute", payload: body });

function tamper(token: string): string {
  const [body, sig] = token.split(".") as [string, string];
  const p = JSON.parse(Buffer.from(body, "base64url").toString());
  p.amount_paise = 1;
  return Buffer.from(JSON.stringify(p)).toString("base64url") + "." + sig;
}

describe("AT2: an invalid gate token causes 403 and NO outbound request", () => {
  it("positive control: a valid token does reach the merchant origin (so the spy works)", async () => {
    h = await makeHarness({ spy: true });
    await readyApproval(h.app, h.clock, "apr_1");
    await exec(h.execBody());
    expect(h.insurerSpy!.count()).toBe(1);
  });
  const bad: [string, (h: Harness) => string][] = [
    ["tampered payload", (x) => tamper(x.token())],
    ["expired", (x) => x.token({ exp: Math.floor(x.clock.now() / 1000) - 1 })],
    ["wrong secret", (x) => x.token({}, "some-other-secret")],
    ["malformed", () => "garbage"],
  ];
  for (const [name, make] of bad) {
    it(`${name}: 403 GATE_TOKEN_INVALID, zero requests to the merchant, Pine or the network`, async () => {
      h = await makeHarness({ spy: true });
      await readyApproval(h.app, h.clock, "apr_1");
      const before = h.fake.calls.length;
      const r = await exec(h.execBody({ gate_token: make(h) }));
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe("GATE_TOKEN_INVALID");
      expect(h.insurerSpy!.count()).toBe(0);
      expect(h.fake.calls.length).toBe(before);
    });
  }
});

describe("AT3: body must equal the token", () => {
  for (const [field, value] of [["amount_paise", AMOUNT + 1], ["terms_hash", OTHER_HASH], ["quote_ref", "Q-OTHER"], ["approval_id", "apr_2"]] as const) {
    it(`${field} differing from the token gives 403 and no outbound`, async () => {
      h = await makeHarness({ spy: true });
      await readyApproval(h.app, h.clock, "apr_1");
      const r = await exec(h.execBody({ [field]: value }));
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe("GATE_TOKEN_INVALID");
      expect(h.insurerSpy!.count()).toBe(0);
      expect(h.fake.calls).toHaveLength(0);
    });
  }
});
```

- [ ] **Step 3: Run and expect failure**

Run: `pnpm test test/mock-flow.test.ts test/execute-gate.test.ts`
Expected: FAIL (404 on `/payments/execute`; `AppContext` lacks payments).

- [ ] **Step 4: Implement**

`src/rails/types.ts`:
```ts
import type { MandateRow, PaymentRow, PaymentStatus } from "../store.js";

export interface RailResult {
  status: PaymentStatus;
  p3p_receipt?: string | null;
  pine_order_id?: string | null;
  checkout_url?: string | null;
  failure_code?: string | null;
}

export interface PayRail {
  /** P3P rails need an active mandate; checkout does not. */
  readonly needsMandate: boolean;
  execute(i: { payment: PaymentRow; mandate: MandateRow | null; grantToken: string | null }): Promise<RailResult>;
  ping(): Promise<boolean>;
}
```
`src/rails/p3p.ts`:
```ts
import { PineLabsOnlineClient, decodeReceipt } from "p3p-client-sdk";
import { PaymentMethod } from "p3p-server-sdk";
import type { Mode } from "@coverageos/contracts";
import type { Config } from "../config.js";
import type { Fetch } from "../http.js";
import type { PineHttp } from "../pine-http.js";
import type { MandateRow, PaymentRow } from "../store.js";
import type { PayRail, RailResult } from "./types.js";

export const committedTermsHash = (challenge: { request: { resource: string } }): string | null =>
  new URL(challenge.request.resource, "http://x").searchParams.get("terms_hash");

const MOCK_MOBILE = "9999999999"; // placeholder, only ever reaches the in-process fake

export class P3PPayRail implements PayRail {
  readonly needsMandate = true;
  constructor(private d: { mode: Extract<Mode, "mock" | "sandbox">; config: Config; fetch: Fetch; pine: PineHttp | null }) {}

  async ping(): Promise<boolean> {
    if (!this.d.pine) return true;
    try { await this.d.pine.token(); return true; } catch { return false; }
  }

  async execute(i: { payment: PaymentRow; mandate: MandateRow | null; grantToken: string | null }): Promise<RailResult> {
    const { config } = this.d;
    const client = PineLabsOnlineClient.create({
      clientId: config.pine.clientId, clientSecret: config.pine.clientSecret,
      env: config.pine.baseUrl as never, maxRetries: 0, fetch: this.d.fetch,
      // Agent-side guard: no Pine token is minted unless the signed challenge commits to the approved terms.
      onChallenge: (ch: any) => {
        if (committedTermsHash(ch) !== i.payment.terms_hash) throw new Error("CHALLENGE_TERMS_MISMATCH");
      },
    } as never);
    try {
      const res = await client.post(i.payment.pay_url, { headers: { "X-CoverageOS-Terms-Hash": i.payment.terms_hash } }, {
        mobileNumber: this.d.mode === "mock" ? MOCK_MOBILE : config.pine.testMobile,
        paymentMethod: PaymentMethod.OTM,
        ...(i.mandate?.provider_ref ? { paymentMethodReferenceId: i.mandate.provider_ref } : {}),
        ...(i.grantToken ? { grantexToken: i.grantToken } : {}),
      } as never);
      const text = await res.text();
      let body: any = null;
      try { body = JSON.parse(text); } catch { /* non-JSON body */ }
      if (res.status === 202) return { status: "pending" };
      if (res.status !== 200) return { status: "failed", failure_code: body?.code ?? body?.error?.code ?? `MERCHANT_HTTP_${res.status}` };
      const header = res.headers.get("payment-receipt");
      if (!header) return { status: "failed", failure_code: "MISSING_PAYMENT_RECEIPT" };
      const decoded: any = decodeReceipt(header);
      // The receipt is unsigned base64url JSON (spike §2.6): sanity-check it, and reconcile via debit status when polling.
      if (decoded?.status !== "success") return { status: "failed", failure_code: "RECEIPT_NOT_SUCCESS" };
      if (decoded?.settlement?.amount !== (i.payment.amount_paise / 100).toFixed(2)) return { status: "failed", failure_code: "RECEIPT_AMOUNT_MISMATCH" };
      return { status: "succeeded", p3p_receipt: header, pine_order_id: decoded.orderId ?? null };
    } catch (e) {
      const err = e as { message?: string; code?: unknown };
      if (err.message?.startsWith("CHALLENGE_TERMS_MISMATCH")) return { status: "failed", failure_code: "CHALLENGE_TERMS_MISMATCH" };
      return { status: "failed", failure_code: typeof err.code === "string" ? err.code : "PINE_ERROR" };
    }
  }
}
```
`src/pine-http.ts` is created in S07.6a; to keep this task compiling, create it now:
```ts
import { randomUUID } from "node:crypto";
import { AppError } from "./errors.js";
import type { Fetch } from "./http.js";

export class PineHttp {
  private cached: { token: string; expiresAtMs: number } | null = null;
  constructor(private d: { baseUrl: string; clientId: string; clientSecret: string; fetch: Fetch; now: () => number }) {}

  async token(): Promise<string> {
    if (this.cached && this.cached.expiresAtMs - 60_000 > this.d.now()) return this.cached.token;
    const res = await this.d.fetch(`${this.d.baseUrl}/api/auth/v1/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "Request-ID": randomUUID(), "Request-Timestamp": new Date(this.d.now()).toISOString() },
      body: JSON.stringify({ client_id: this.d.clientId, client_secret: this.d.clientSecret, grant_type: "client_credentials" }),
    });
    const body = (await res.json().catch(() => null)) as any;
    const token = body?.access_token ?? body?.data?.access_token;
    if (!res.ok || typeof token !== "string") throw new AppError(502, "PINE_AUTH_FAILED", "Pine token request failed", { upstream_status: res.status });
    const exp = Date.parse(body?.expires_at ?? body?.data?.expires_at ?? "");
    this.cached = { token, expiresAtMs: Number.isNaN(exp) ? this.d.now() + 30 * 60_000 : exp };
    return token;
  }

  async request(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
    const res = await this.d.fetch(`${this.d.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.token()}`, "Content-Type": "application/json", Accept: "application/json",
        "Request-ID": randomUUID(), "Request-Timestamp": new Date(this.d.now()).toISOString(),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 401) this.cached = null;
    return { status: res.status, body: await res.json().catch(() => null) };
  }
}
```
`src/payments.ts`:
```ts
import { createHash } from "node:crypto";
import { canonicalJson } from "@coverageos/contracts";
import { RAIL_CAP_PAISE, type Config } from "./config.js";
import { AppError } from "./errors.js";
import { verifyGateToken } from "./gate.js";
import { newId } from "./ids.js";
import type { PayRail, RailResult } from "./rails/types.js";
import type { PaymentReceipt } from "./types.js";
import type { PaymentRow, Store } from "./store.js";

export interface ExecuteBody {
  approval_id: string; gate_token: string; quote_ref: string; pay_url: string;
  amount_paise: number; terms_hash: string; idempotency_key: string;
}

const fingerprint = (b: ExecuteBody) =>
  createHash("sha256").update(canonicalJson({ approval_id: b.approval_id, quote_ref: b.quote_ref, pay_url: b.pay_url, amount_paise: b.amount_paise, terms_hash: b.terms_hash })).digest("hex");

export class PaymentService {
  constructor(private d: { config: Config; store: Store; rail: PayRail; now: () => number; sleep: (ms: number) => Promise<void> }) {}

  private checkGate(b: ExecuteBody): void {
    const verdict = verifyGateToken(b.gate_token, { secret: this.d.config.gateSecret, nowS: Math.floor(this.d.now() / 1000) });
    if (!verdict.valid) throw new AppError(403, "GATE_TOKEN_INVALID", "gate token rejected", { reason: verdict.reason });
    const claims = verdict.payload;
    const mismatched = (["approval_id", "terms_hash", "quote_ref", "amount_paise"] as const).filter((k) => claims[k] !== b[k]);
    if (mismatched.length) throw new AppError(403, "GATE_TOKEN_INVALID", "request does not match the gate token", { mismatched });
  }

  private checkPayUrl(b: ExecuteBody): void {
    let u: URL;
    try { u = new URL(b.pay_url); } catch { throw new AppError(422, "PAY_URL_NOT_ALLOWED", "pay_url is not a URL"); }
    const allowed = new URL(this.d.config.insurerSimUrl).origin;
    if (u.origin !== allowed || u.pathname !== `/v1/quotes/${b.quote_ref}/pay`) {
      throw new AppError(422, "PAY_URL_NOT_ALLOWED", "pay_url must be the insurer-sim pay route for this quote");
    }
    if (b.amount_paise > RAIL_CAP_PAISE) throw new AppError(422, "AMOUNT_EXCEEDS_RAIL_CAP", "amount exceeds the rail cap");
  }

  async execute(b: ExecuteBody): Promise<{ status: 200 | 202; receipt: PaymentReceipt }> {
    this.checkGate(b);            // 403, nothing outbound
    this.checkPayUrl(b);          // 422, nothing outbound
    const fp = fingerprint(b);
    const existing = this.d.store.getPaymentByKey(b.idempotency_key);
    if (existing) {
      if (existing.fingerprint !== fp) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "idempotency_key was used with a different request");
      return this.respond(existing);
    }
    const mandate = this.d.rail.needsMandate ? this.d.store.activeMandateForApproval(b.approval_id) ?? null : null;
    if (this.d.rail.needsMandate && !mandate) throw new AppError(409, "MANDATE_NOT_ACTIVE", "no active mandate for this approval");
    const grantToken = mandate ? this.d.store.getConsent(mandate.consent_id)?.grant_token ?? null : null;

    const t = this.d.now();
    let row: PaymentRow = {
      payment_id: newId("pay", t), approval_id: b.approval_id, idempotency_key: b.idempotency_key, fingerprint: fp,
      quote_ref: b.quote_ref, pay_url: b.pay_url, terms_hash: b.terms_hash, amount_paise: b.amount_paise, mode: this.d.config.mode,
      status: "pending", p3p_receipt: null, pine_order_id: null, checkout_url: null, failure_code: null,
      issue_state: "none", created_at: t, updated_at: t,
    };
    this.d.store.insertPayment(row); // synchronous: a concurrent duplicate now sees this row
    let result: RailResult;
    try {
      result = await this.d.rail.execute({ payment: row, mandate, grantToken });
    } catch {
      result = { status: "failed", failure_code: "RAIL_ERROR" };
    }
    row = this.apply(row, result);
    return this.respond(row);
  }

  protected apply(row: PaymentRow, r: RailResult): PaymentRow {
    const cur = this.d.store.getPayment(row.payment_id);
    if (cur && cur.status !== "pending" && row.status === "pending") return cur; // never downgrade a terminal payment (racing refreshes)
    const patch: Partial<PaymentRow> = { status: r.status, updated_at: this.d.now() };
    if (r.p3p_receipt !== undefined) patch.p3p_receipt = r.p3p_receipt;
    if (r.pine_order_id !== undefined) patch.pine_order_id = r.pine_order_id;
    if (r.checkout_url !== undefined) patch.checkout_url = r.checkout_url;
    if (r.failure_code !== undefined) patch.failure_code = r.failure_code;
    this.d.store.updatePayment(row.payment_id, patch);
    return { ...row, ...patch };
  }

  protected respond(row: PaymentRow): { status: 200 | 202; receipt: PaymentReceipt } {
    return { status: row.status === "pending" ? 202 : 200, receipt: this.d.store.toReceipt(row) };
  }
}
```
`src/routes/payments.ts`:
```ts
import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context.js";

export function registerPayments(app: FastifyInstance, ctx: AppContext): void {
  app.post("/payments/execute", {
    schema: { body: {
      type: "object", additionalProperties: false,
      required: ["approval_id", "gate_token", "quote_ref", "pay_url", "amount_paise", "terms_hash", "idempotency_key"],
      properties: {
        approval_id: { type: "string", minLength: 1 }, gate_token: { type: "string", minLength: 1 }, quote_ref: { type: "string", minLength: 1 },
        pay_url: { type: "string", minLength: 1 }, amount_paise: { type: "integer", minimum: 1 },
        terms_hash: { type: "string", minLength: 1 }, idempotency_key: { type: "string", minLength: 1, maxLength: 128 },
      },
    } },
  }, async (req, reply) => {
    const { status, receipt } = await ctx.payments.execute(req.body as never);
    return reply.status(status).send(receipt);
  });
}
```
`src/context.ts`: import `PineHttp`, `P3PPayRail`, `PayRail`, `PaymentService`; add `rail: PayRail; payments: PaymentService;` to `AppContext`; in `createContext` add
```ts
  const pine = config.mode === "mock" ? null : new PineHttp({ baseUrl: config.pine.baseUrl, clientId: config.pine.clientId, clientSecret: config.pine.clientSecret, fetch: outbound, now });
  const rail: PayRail = new P3PPayRail({ mode: config.mode === "sandbox" ? "sandbox" : "mock", config, fetch: railFetch, pine });
  const payments = new PaymentService({ config, store, rail, now, sleep });
```
(`sleep` is a const defined next to `now`), and return `rail, payments`. Change `pineReachable` to `() => rail.ping()` (define after `rail`). In `src/routes/index.ts` register `registerPayments(app, ctx)`. (S07.6a replaces the `rail` line for `fallback_checkout`.)

- [ ] **Step 5: Run and expect pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS. If the SDK rejects the placeholder mobile or the fake token shape, adjust only `mock/pine.ts` (its shapes are inferred and marked UNVERIFIED in the spike).

- [ ] **Step 6: Commit**

```bash
git add services/payments
git commit -m "feat(S07.5): execute flow with gate checks, idempotency and the mock P3P 402 cycle"
```

---

### Task S07.5b: Debit polling (30 s) and `GET /payments/:id`

**Files:**
- Modify: `src/rails/types.ts`, `src/rails/p3p.ts`, `src/payments.ts`, `src/routes/payments.ts`
- Test: `test/debit-polling.test.ts`

**Interfaces:**
- Consumes: `PineLabsOnlineP3P.getDebitStatus(idempotencyKey)` (p3p-server-sdk; the merchant's debit `Idempotency-Key` is `quote_ref`), `FakePine.debitMode/debitStatuses`.
- Produces:
  - `PayRail.pollOnExecute: boolean`, `PayRail.refresh(payment) -> RailResult | null` (null means unknown or transient, keep the stored state).
  - `PaymentService.get(id) -> {status, receipt}`, `PaymentService.refreshByRow(row)`.
  - `mapDebitStatus(raw) -> RailResult`.
  - HTTP `GET /payments/:payment_id`.

Behaviour:
- On `pending` after execute in P3P modes, poll the debit status every 1 s for at most 30 s (injected `sleep` and `now`), never re-POST the debit (an OTM allows one capture).
- `SUCCESS` gives succeeded, `FAILED` gives failed with `failure_code: "DEBIT_FAILED"`, anything else stays pending.
- Still pending at the deadline: return 202 with a pending receipt; core keeps polling `GET /payments/:id`.

- [ ] **Step 1: Write the failing test**

`test/debit-polling.test.ts`:
```ts
import { describe, it, expect, afterEach } from "vitest";
import { makeHarness, type Harness } from "./helpers/app.js";
import { readyApproval } from "./helpers/flow.js";

let h: Harness;
afterEach(async () => { await h.close(); });
const exec = () => h.app.inject({ method: "POST", url: "/payments/execute", payload: h.execBody() });
const debitPosts = () => h.fake.calls.filter((c) => c.method === "POST" && c.path === "/mpp/v1/debit").length;

describe("debit polling", () => {
  it("202 from the merchant is polled by idempotency key until SUCCESS, without a second debit", async () => {
    h = await makeHarness();
    h.fake.debitMode = "pending";
    h.fake.debitStatuses = ["PENDING", "PENDING", "SUCCESS"];
    await readyApproval(h.app, h.clock, "apr_1");
    const start = h.clock.now();
    const r = await exec();
    expect(r.statusCode).toBe(200);
    expect(r.json().status).toBe("succeeded");
    expect(h.clock.now() - start).toBeGreaterThanOrEqual(1_000);
    expect(debitPosts()).toBe(1);
    expect(h.fake.calls.some((c) => c.method === "GET" && c.path === "/mpp/v1/debit/Q-DEMO-1")).toBe(true);
  });
  it("FAILED debit gives a failed receipt with DEBIT_FAILED", async () => {
    h = await makeHarness();
    h.fake.debitMode = "pending";
    h.fake.debitStatuses = ["FAILED"];
    await readyApproval(h.app, h.clock, "apr_1");
    const r = await exec();
    expect(r.json()).toMatchObject({ status: "failed", failure_code: "DEBIT_FAILED" });
  });
  it("still pending after 30 s returns 202 pending; GET /payments/:id later reconciles", async () => {
    h = await makeHarness();
    h.fake.debitMode = "pending";
    h.fake.debitStatuses = ["PENDING"];
    await readyApproval(h.app, h.clock, "apr_1");
    const start = h.clock.now();
    const r = await exec();
    expect(r.statusCode).toBe(202);
    expect(r.json().status).toBe("pending");
    expect(h.clock.now() - start).toBeGreaterThanOrEqual(30_000);
    const id = r.json().payment_id;
    expect((await h.app.inject({ url: `/payments/${id}` })).json().status).toBe("pending");
    h.fake.debitStatuses = ["SUCCESS"];
    const g = await h.app.inject({ url: `/payments/${id}` });
    expect(g.statusCode).toBe(200);
    expect(g.json().status).toBe("succeeded");
    expect(debitPosts()).toBe(1);
  });
  it("GET unknown payment is 404 PAYMENT_NOT_FOUND", async () => {
    h = await makeHarness();
    const g = await h.app.inject({ url: "/payments/pay_missing" });
    expect(g.statusCode).toBe(404);
    expect(g.json().error.code).toBe("PAYMENT_NOT_FOUND");
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `pnpm test test/debit-polling.test.ts`
Expected: FAIL (execute returns 202 immediately with no polling; `GET /payments/:id` is 404 route).

- [ ] **Step 3: Implement**

`src/rails/types.ts`: replace `PayRail` with
```ts
export interface PayRail {
  /** P3P rails need an active mandate; checkout does not. */
  readonly needsMandate: boolean;
  /** True when execute() should poll refresh() for up to 30 s (P3P debit status). */
  readonly pollOnExecute: boolean;
  execute(i: { payment: PaymentRow; mandate: MandateRow | null; grantToken: string | null }): Promise<RailResult>;
  /** Re-read the truth from Pine. null = unknown or transient failure: keep the stored state. */
  refresh(payment: PaymentRow): Promise<RailResult | null>;
  ping(): Promise<boolean>;
}
```
`src/rails/p3p.ts`: add imports `PaymentGateway, PineLabsOnlineP3P` from `p3p-server-sdk`; add `readonly pollOnExecute = true;` and, inside the class:
```ts
  async refresh(p: PaymentRow): Promise<RailResult | null> {
    try {
      const { config } = this.d;
      const server = PineLabsOnlineP3P.create({
        clientId: config.pine.clientId, clientSecret: config.pine.clientSecret, merchantId: config.pine.merchantId || undefined,
        env: config.pine.baseUrl as never, realm: config.pine.baseUrl, paymentGateway: PaymentGateway.PineLabsOnline,
        availablePaymentMethods: [PaymentMethod.OTM], fetch: this.d.fetch, maxRetries: 0,
      } as never);
      return mapDebitStatus(await server.getDebitStatus(p.quote_ref));
    } catch {
      return null;
    }
  }
```
and at file level:
```ts
export function mapDebitStatus(raw: any): RailResult {
  const s = String(raw?.status ?? raw?.payment_status ?? "").toUpperCase();
  if (s === "SUCCESS") return { status: "succeeded", pine_order_id: raw?.order_id ?? null };
  if (s === "FAILED") return { status: "failed", failure_code: "DEBIT_FAILED" };
  return { status: "pending" }; // PENDING, CREATED, OMS_PAYMENT_SUBMITTED, PROCESSING, unknown
}
```
`src/payments.ts`: inside `execute`, after `row = this.apply(row, result);` insert
```ts
    if (row.status === "pending" && this.d.rail.pollOnExecute) row = await this.pollDebit(row);
```
and add methods:
```ts
  private async pollDebit(row: PaymentRow): Promise<PaymentRow> {
    const deadline = this.d.now() + 30_000;
    while (row.status === "pending" && this.d.now() < deadline) {
      await this.d.sleep(1_000);
      const r = await this.d.rail.refresh(row);
      if (r) row = this.apply(row, r);
    }
    return row;
  }

  /** Pending payments are reconciled with Pine on every read; terminal ones are returned as stored. */
  async refreshByRow(row: PaymentRow): Promise<PaymentRow> {
    if (row.status !== "pending") return row;
    const r = await this.d.rail.refresh(row);
    return r ? this.apply(row, r) : row;
  }

  async get(id: string): Promise<{ status: 200 | 202; receipt: PaymentReceipt }> {
    const row = this.d.store.getPayment(id);
    if (!row) throw new AppError(404, "PAYMENT_NOT_FOUND", "payment not found");
    return this.respond(await this.refreshByRow(row));
  }
```
`src/routes/payments.ts`: add inside `registerPayments`:
```ts
  app.get("/payments/:payment_id", async (req, reply) => {
    const { status, receipt } = await ctx.payments.get((req.params as { payment_id: string }).payment_id);
    return reply.status(status).send(receipt);
  });
```
Note: the interfaces sheet lists `GET /payments/:payment_id` as returning a `Receipt`. Returning 202 for pending is a status-code refinement; core reads the body. If core's client treats non-200 as an error, change `get` to always answer 200 (one-line change in the route).

- [ ] **Step 4: Run and expect pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS. If `getDebitStatus` returns a differently named field, adjust only `mapDebitStatus`.

- [ ] **Step 5: Commit**

```bash
git add services/payments
git commit -m "feat(S07.5): poll debit status for up to 30s and refresh payments on read"
```

---

### Task S07.5c: Pine webhooks with HMAC signature verification

**Files:**
- Create: `src/webhook-signature.ts`, `src/routes/webhooks.ts`, `test/webhooks.test.ts`
- Modify: `src/routes/index.ts`

**Interfaces:**
- Consumes: `PaymentService.refreshByRow`, `Store.findPayment`, `Config.pine.webhookSecret`. Spike §2.7: `webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<base64>` (space-separated list allowed); signature is `base64(HMAC_SHA256(base64_decode(secret), id + "." + ts + "." + rawBody))`.
- Produces: `verifyPineWebhook(...) -> boolean`; `POST /webhooks/pine` (200 `{ok:true, matched}`; 401 `INVALID_SIGNATURE`; 503 `WEBHOOK_NOT_CONFIGURED`). The webhook only triggers a refresh from Pine; the body is never trusted for status (the receipt is unsigned and P3P events are undocumented, spike §2.6, §2.7).

- [ ] **Step 1: Write the failing test**

`test/webhooks.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { verifyPineWebhook } from "../src/webhook-signature.js";
import { buildServer } from "../src/server.js";
import { Store } from "../src/store.js";
import { testConfig } from "./helpers/env.js";
import { makeClock } from "./helpers/clock.js";

// Pine's published example vector (docs: developer-tools/webhooks/signature-verification)
const V = { secret: "YWJjMTIzNA==", id: "msg_2nEfCaUDn9fynC9Kz2upo1QSydl", ts: "1728543028", body: '{"payload":"payload"}', sig: "v1,Ns46HrH+Nfu9dZtBUVvSLyrOD5JH0SAGlNo3M5yobfQ=" };

describe("verifyPineWebhook", () => {
  const ok = (over: object = {}) => verifyPineWebhook({ secretB64: V.secret, id: V.id, timestamp: V.ts, signatureHeader: V.sig, rawBody: V.body, nowSec: 1728543028, ...over });
  it("reproduces the docs vector", () => { expect(ok()).toBe(true); });
  it("accepts one valid entry among several", () => { expect(ok({ signatureHeader: `v1,AAAA ${V.sig}` })).toBe(true); });
  it("rejects a changed body, wrong secret and unsupported version", () => {
    expect(ok({ rawBody: '{"payload":"x"}' })).toBe(false);
    expect(ok({ secretB64: Buffer.from("other").toString("base64") })).toBe(false);
    expect(ok({ signatureHeader: V.sig.replace("v1,", "v2,") })).toBe(false);
  });
  it("rejects a stale timestamp (replay window 5 min)", () => { expect(ok({ nowSec: 1728543028 + 301 })).toBe(false); });
});

describe("POST /webhooks/pine", () => {
  const env = { PINE_WEBHOOK_SECRET: V.secret };
  const sign = (id: string, ts: string, body: string) => "v1," + createHmac("sha256", Buffer.from(V.secret, "base64")).update(`${id}.${ts}.${body}`).digest("base64");
  const seed = (store: Store) => store.insertPayment({
    payment_id: "pay_W1", approval_id: "a", idempotency_key: "k", fingerprint: "f", quote_ref: "Q1", pay_url: "u", terms_hash: "h",
    amount_paise: 5, mode: "mock", status: "pending", p3p_receipt: null, pine_order_id: "order_W1", checkout_url: null,
    failure_code: null, issue_state: "none", created_at: 1, updated_at: 1,
  });

  it("503 when no secret is configured", async () => {
    const app = buildServer({ config: testConfig() });
    const r = await app.inject({ method: "POST", url: "/webhooks/pine", payload: "{}", headers: { "content-type": "application/json" } });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("WEBHOOK_NOT_CONFIGURED");
  });
  it("401 on a bad signature and 200 on a good one; unknown payments are ignored", async () => {
    const clock = makeClock("2026-09-25T10:00:00Z");
    const store = new Store(":memory:");
    seed(store);
    const app = buildServer({ config: testConfig(env), store, now: clock.now });
    const body = JSON.stringify({ event_type: "ORDER_PROCESSED", data: { order_id: "order_UNKNOWN" } });
    const ts = String(Math.floor(clock.now() / 1000));
    const headers = { "content-type": "application/json", "webhook-id": "msg_1", "webhook-timestamp": ts };
    const bad = await app.inject({ method: "POST", url: "/webhooks/pine", payload: body, headers: { ...headers, "webhook-signature": "v1,AAAA" } });
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe("INVALID_SIGNATURE");
    const good = await app.inject({ method: "POST", url: "/webhooks/pine", payload: body, headers: { ...headers, "webhook-signature": sign("msg_1", ts, body) } });
    expect(good.statusCode).toBe(200);
    expect(good.json()).toEqual({ ok: true, matched: false });
  });
  it("a signed event for a known order refreshes that payment from Pine (mock debit SUCCESS)", async () => {
    const clock = makeClock("2026-09-25T10:00:00Z");
    const store = new Store(":memory:");
    seed(store);
    const app = buildServer({ config: testConfig(env), store, now: clock.now });
    const body = JSON.stringify({ event_type: "ORDER_PROCESSED", data: { order_id: "order_W1" } });
    const ts = String(Math.floor(clock.now() / 1000));
    const r = await app.inject({ method: "POST", url: "/webhooks/pine", payload: body, headers: { "content-type": "application/json", "webhook-id": "msg_2", "webhook-timestamp": ts, "webhook-signature": sign("msg_2", ts, body) } });
    expect(r.json()).toEqual({ ok: true, matched: true });
    expect(store.getPayment("pay_W1")?.status).toBe("succeeded");
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `pnpm test test/webhooks.test.ts`
Expected: FAIL (cannot resolve `../src/webhook-signature.js`).

- [ ] **Step 3: Implement**

`src/webhook-signature.ts`:
```ts
import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyPineWebhook(a: {
  secretB64: string; id: string; timestamp: string; signatureHeader: string; rawBody: string; nowSec: number; toleranceSec?: number;
}): boolean {
  const ts = Number(a.timestamp);
  if (!Number.isInteger(ts) || Math.abs(a.nowSec - ts) > (a.toleranceSec ?? 300)) return false;
  const expected = createHmac("sha256", Buffer.from(a.secretB64, "base64")).update(`${a.id}.${a.timestamp}.${a.rawBody}`).digest();
  return a.signatureHeader.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}
```
`src/routes/webhooks.ts`:
```ts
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
```
Register `registerWebhooks(app, ctx)` in `src/routes/index.ts`. The third test relies on mock mode: `refresh` calls `getDebitStatus("Q1")` on the fake, whose default status list is `["SUCCESS"]`.

- [ ] **Step 4: Run and expect pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/payments
git commit -m "feat(S07.5): Pine webhook endpoint with HMAC signature verification"
```

---

### Task S07.6a: `fallback_checkout` execute (gate-then-checkout, 202 pending with `checkout_url`)

**Files:**
- Create: `src/rails/checkout.ts`, `test/helpers/fallback.ts`, `test/fallback.test.ts`
- Modify: `src/context.ts`

**Interfaces:**
- Consumes: `PineHttp` (from S07.5a), `PayRail`, `PaymentService`. Proven live 2026-09-20: `POST /api/checkout/v1/orders` with `pre_auth:false`, `allowed_payment_methods:["CARD"]` returns `{order_id, redirect_url}` (fields may be under `data`); `GET /api/pay/v1/orders/{id}`; statuses `CREATED`, `ATTEMPTED`, `PROCESSED`, `FAILED`, `CANCELLED`.
- Produces: `CheckoutPayRail` (`needsMandate=false`, `pollOnExecute=false`), so `POST /payments/execute` returns 202 `Receipt{status:"pending", checkout_url, pine_order_id, mode:"fallback_checkout"}`; `GET /payments/:id` maps the Pine order status (PROCESSED handling arrives in S07.6b).

The order is created only after the gate token verified (`PaymentService` order), so there is no charge path before the terms re-check, and on a pause no order exists. `merchant_order_reference` is the `payment_id` (unique, under 50 chars). `merchant_metadata` carries `quote_ref` and `terms_hash`, no PII. The `checkout_url` contains a bearer-like `token=` query: it is returned to the caller and stored, never logged, and stripped from evidence (S07.7).

- [ ] **Step 1: Write the test harness and failing tests**

`test/helpers/fallback.ts`:
```ts
import { buildServer } from "../../src/server.js";
import { makeOutbound } from "../../src/http.js";
import { testConfig } from "./env.js";
import { makeClock } from "./clock.js";
import { strictAgent } from "./mock-agent.js";
import { mintGateToken } from "./token.js";
import { AMOUNT, QUOTE_REF, TERMS_HASH } from "./fixtures.js";

export const PINE = "https://pluraluat.v2.pinepg.in";
export const SIM = "http://insurer.test";

export interface FallbackState {
  orderStatus: string; errorCode: string | null; issueStatus: number; issueBody: object;
  tokenCalls: number; orders: any[]; orderGets: number; issues: any[];
}

export function makeFallbackHarness() {
  const clock = makeClock();
  const agent = strictAgent();
  const st: FallbackState = { orderStatus: "CREATED", errorCode: null, issueStatus: 200, issueBody: { issuance: { simulated_policy_ref: "SIM-1" } }, tokenCalls: 0, orders: [], orderGets: 0, issues: [] };
  const pine = agent.get(PINE);
  pine.intercept({ path: "/api/auth/v1/token", method: "POST" })
    .reply(() => { st.tokenCalls += 1; return { statusCode: 200, data: { access_token: "t-not-real", expires_at: new Date(clock.now() + 3_600_000).toISOString() } }; }).persist();
  pine.intercept({ path: "/api/checkout/v1/orders", method: "POST" })
    .reply((o) => { st.orders.push(JSON.parse(String(o.body))); return { statusCode: 200, data: { token: "tok", order_id: "order_1", redirect_url: "https://checkout.example/?token=SECRET&x=1" } }; }).persist();
  pine.intercept({ path: "/api/pay/v1/orders/order_1", method: "GET" })
    .reply(() => { st.orderGets += 1; return { statusCode: 200, data: { data: { order_id: "order_1", status: st.orderStatus, payments: st.errorCode ? [{ error_detail: { code: st.errorCode } }] : [] } } }; }).persist();
  agent.get(SIM).intercept({ path: `/v1/quotes/${QUOTE_REF}/issue`, method: "POST" })
    .reply((o) => { st.issues.push(JSON.parse(String(o.body))); return { statusCode: st.issueStatus, data: st.issueBody }; }).persist();

  const env = {
    PINE_MODE: "fallback_checkout", PINE_CLIENT_ID: "id", PINE_CLIENT_SECRET: "sec", GRANTEX_API_KEY: "gx", GRANTEX_AGENT_ID: "ag_1",
    GRANTEX_REDIRECT_URI: "https://payments.example/grantex/callback", INSURER_SIM_URL: SIM,
  };
  const app = buildServer({ config: testConfig(env), fetch: makeOutbound(agent), now: clock.now, sleep: clock.sleep });
  const claims = () => ({ approval_id: "apr_1", terms_hash: TERMS_HASH, quote_ref: QUOTE_REF, amount_paise: AMOUNT, exp: Math.floor(clock.now() / 1000) + 120 });
  return {
    app, clock, st, agent,
    body: (o: object = {}) => ({ approval_id: "apr_1", gate_token: mintGateToken(claims()), quote_ref: QUOTE_REF, pay_url: `${SIM}/v1/quotes/${QUOTE_REF}/pay`, amount_paise: AMOUNT, terms_hash: TERMS_HASH, idempotency_key: "idem-1", ...o }),
    token: (o: object = {}, secret?: string) => mintGateToken({ ...claims(), ...o }, secret),
    exec: function (this: any, o: object = {}) { return app.inject({ method: "POST", url: "/payments/execute", payload: this.body(o) }); },
  };
}
```
`test/fallback.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { makeFallbackHarness } from "./helpers/fallback.js";
import { AMOUNT } from "./helpers/fixtures.js";

describe("fallback_checkout execute (gate-then-checkout)", () => {
  it("F1: a valid token creates one plain CARD order and returns 202 pending with checkout_url", async () => {
    const h = makeFallbackHarness();
    const r = await h.exec();
    expect(r.statusCode).toBe(202);
    expect(r.json()).toMatchObject({
      status: "pending", mode: "fallback_checkout", amount_paise: AMOUNT, pine_order_id: "order_1",
      checkout_url: "https://checkout.example/?token=SECRET&x=1", failure_code: null,
    });
    expect(h.st.orders).toHaveLength(1);
    expect(h.st.orders[0]).toMatchObject({
      order_amount: { value: AMOUNT, currency: "INR" }, pre_auth: false, allowed_payment_methods: ["CARD"],
      integration_mode: "REDIRECT", merchant_order_reference: r.json().payment_id,
    });
    expect(h.st.orders[0].merchant_metadata).toEqual({ quote_ref: "Q-DEMO-1", terms_hash: expect.stringMatching(/^sha256:/) });
    expect(h.st.issues).toHaveLength(0);
  });
  it("F2: an invalid token (and a mismatching amount) makes no Pine call at all, not even auth", async () => {
    const h = makeFallbackHarness();
    for (const p of [{ gate_token: h.token({}, "wrong-secret") }, { gate_token: h.token({ exp: 1 }) }, { amount_paise: AMOUNT + 1 }]) {
      const r = await h.exec(p);
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe("GATE_TOKEN_INVALID");
    }
    expect(h.st.tokenCalls).toBe(0);
    expect(h.st.orders).toHaveLength(0);
  });
  it("F3: the same idempotency key returns the same receipt and creates no second order", async () => {
    const h = makeFallbackHarness();
    const a = await h.exec();
    const b = await h.exec();
    expect(b.statusCode).toBe(202);
    expect(b.json()).toEqual(a.json());
    expect(h.st.orders).toHaveLength(1);
  });
  it("F5: ATTEMPTED and CREATED stay pending on GET, and nothing is issued", async () => {
    const h = makeFallbackHarness();
    const id = (await h.exec()).json().payment_id;
    for (const s of ["CREATED", "ATTEMPTED"]) {
      h.st.orderStatus = s;
      const g = await h.app.inject({ url: `/payments/${id}` });
      expect(g.statusCode).toBe(202);
      expect(g.json().status).toBe("pending");
    }
    expect(h.st.issues).toHaveLength(0);
  });
  it("F6: FAILED surfaces Pine's error_detail.code; CANCELLED without one gets a derived code", async () => {
    const h = makeFallbackHarness();
    const id = (await h.exec()).json().payment_id;
    h.st.orderStatus = "FAILED"; h.st.errorCode = "PAYMENT_DECLINED";
    const g = await h.app.inject({ url: `/payments/${id}` });
    expect(g.statusCode).toBe(200);
    expect(g.json()).toMatchObject({ status: "failed", failure_code: "PAYMENT_DECLINED" });
    const h2 = makeFallbackHarness();
    const id2 = (await h2.exec()).json().payment_id;
    h2.st.orderStatus = "CANCELLED";
    expect((await h2.app.inject({ url: `/payments/${id2}` })).json()).toMatchObject({ status: "failed", failure_code: "PINE_ORDER_CANCELLED" });
    expect(h.st.issues).toHaveLength(0);
  });
  it("Pine order creation failure (422 PRE_AUTH_DISABLED style) gives a failed receipt with Pine's code", async () => {
    const { buildServer } = await import("../src/server.js");
    const { makeOutbound } = await import("../src/http.js");
    const { testConfig } = await import("./helpers/env.js");
    const { strictAgent } = await import("./helpers/mock-agent.js");
    const { makeClock } = await import("./helpers/clock.js");
    const { mintGateToken } = await import("./helpers/token.js");
    const { TERMS_HASH, QUOTE_REF } = await import("./helpers/fixtures.js");
    const agent = strictAgent();
    const pine = agent.get("https://pluraluat.v2.pinepg.in");
    pine.intercept({ path: "/api/auth/v1/token", method: "POST" }).reply(200, { access_token: "t", expires_at: "2099-01-01T00:00:00Z" }).persist();
    pine.intercept({ path: "/api/checkout/v1/orders", method: "POST" }).reply(422, { code: "OPERATION_NOT_ALLOWED", message: "PreAuth disabled for Merchant" });
    const clock = makeClock();
    const app = buildServer({
      config: testConfig({ PINE_MODE: "fallback_checkout", PINE_CLIENT_ID: "id", PINE_CLIENT_SECRET: "s", GRANTEX_API_KEY: "g", GRANTEX_AGENT_ID: "a", GRANTEX_REDIRECT_URI: "https://p.example/cb", INSURER_SIM_URL: "http://insurer.test" }),
      fetch: makeOutbound(agent), now: clock.now,
    });
    const exp = Math.floor(clock.now() / 1000) + 120;
    const r = await app.inject({ method: "POST", url: "/payments/execute", payload: {
      approval_id: "apr_1", quote_ref: QUOTE_REF, pay_url: `http://insurer.test/v1/quotes/${QUOTE_REF}/pay`, amount_paise: AMOUNT, terms_hash: TERMS_HASH, idempotency_key: "k",
      gate_token: mintGateToken({ approval_id: "apr_1", terms_hash: TERMS_HASH, quote_ref: QUOTE_REF, amount_paise: AMOUNT, exp }),
    } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ status: "failed", failure_code: "OPERATION_NOT_ALLOWED", checkout_url: null });
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `pnpm test test/fallback.test.ts`
Expected: FAIL (the P3P rail is still used: `MANDATE_NOT_ACTIVE` 409).

- [ ] **Step 3: Implement**

`src/rails/checkout.ts`:
```ts
import type { Config } from "../config.js";
import type { PineHttp } from "../pine-http.js";
import type { PaymentRow } from "../store.js";
import type { PayRail, RailResult } from "./types.js";

const errorCode = (body: any): string | null => {
  const c = body?.code ?? body?.error?.code ?? body?.error_detail?.code;
  return typeof c === "string" ? c : null;
};

export class CheckoutPayRail implements PayRail {
  readonly needsMandate = false;
  readonly pollOnExecute = false;
  constructor(private d: { config: Config; pine: PineHttp }) {}

  async ping(): Promise<boolean> {
    try { await this.d.pine.token(); return true; } catch { return false; }
  }

  async execute({ payment }: { payment: PaymentRow }): Promise<RailResult> {
    const r = await this.d.pine.request("POST", "/api/checkout/v1/orders", {
      merchant_order_reference: payment.payment_id,
      order_amount: { value: payment.amount_paise, currency: "INR" },
      integration_mode: "REDIRECT",
      pre_auth: false, // card pre-auth is disabled on the test merchant; plain checkout is the proven path
      allowed_payment_methods: ["CARD"],
      callback_url: this.d.config.pine.checkoutReturnUrl,
      merchant_metadata: { quote_ref: payment.quote_ref, terms_hash: payment.terms_hash },
    });
    const data = r.body?.data ?? r.body;
    if (r.status >= 200 && r.status < 300 && typeof data?.order_id === "string" && typeof data?.redirect_url === "string") {
      return { status: "pending", pine_order_id: data.order_id, checkout_url: data.redirect_url };
    }
    return { status: "failed", failure_code: errorCode(r.body) ?? `PINE_ORDER_CREATE_${r.status}` };
  }

  /** Reads the Pine order. PROCESSED handling (issue the policy once) is added in S07.6b. */
  async refresh(p: PaymentRow): Promise<RailResult | null> {
    if (!p.pine_order_id) return null;
    try {
      const r = await this.d.pine.request("GET", `/api/pay/v1/orders/${encodeURIComponent(p.pine_order_id)}`);
      if (r.status < 200 || r.status >= 300) return null;
      const order = r.body?.data ?? r.body;
      const status = String(order?.status ?? "").toUpperCase();
      if (status === "FAILED" || status === "CANCELLED") {
        const detail = order?.error_detail ?? order?.payments?.at?.(-1)?.error_detail;
        return { status: "failed", failure_code: errorCode({ error_detail: detail }) ?? `PINE_ORDER_${status}` };
      }
      return { status: "pending" }; // CREATED, ATTEMPTED (a declined card can be retried on the same order)
    } catch {
      return null;
    }
  }
}
```
In `src/context.ts` import `CheckoutPayRail` and replace the `rail` construction with:
```ts
  const rail: PayRail = config.mode === "fallback_checkout"
    ? new CheckoutPayRail({ config, pine: pine! })
    : new P3PPayRail({ mode: config.mode === "sandbox" ? "sandbox" : "mock", config, fetch: railFetch, pine });
```
(`pine` is non-null outside mock mode).

- [ ] **Step 4: Run and expect pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/payments
git commit -m "feat(S07.6): fallback_checkout creates the order only after the gate token and returns a pending receipt"
```

---

### Task S07.6b: `fallback_checkout` refresh, issue the policy exactly once

**Files:**
- Create: `src/insurer.ts`, `test/fallback-issue.test.ts`
- Modify: `src/rails/checkout.ts`, `src/context.ts`

**Interfaces:**
- Consumes: interfaces sheet §4.1 `POST /v1/quotes/:quote_ref/issue` body `{terms_hash, payment_ref}` gives 200 `{issuance}`, 409 `TERMS_HASH_MISMATCH`, or 409 `ALREADY_ISSUED` (a replay with the same `payment_ref` returns the same 200). `Store.claimIssue`.
- Produces:
  - `InsurerClient.issue({quote_ref, terms_hash, payment_ref}) -> {ok:true} | {ok:false, code, retryable}`.
  - `CheckoutPayRail.refresh` finalises: `PROCESSED` claims the issue slot atomically, calls `/issue` once, then reports `succeeded`.

Rules (resolved ambiguities):
- `succeeded` means paid and issued. If `/issue` fails transiently (network or 5xx), the slot is released and the payment stays `pending`, so the next poll retries safely (the insurer is idempotent on `payment_ref`).
- `409 TERMS_HASH_MISMATCH` or `409 ALREADY_ISSUED` (with a different `payment_ref`) after capture: `failed` with `failure_code` `ISSUE_TERMS_HASH_MISMATCH` or `ISSUE_ALREADY_ISSUED`, slot `rejected`. Money has moved and refunds are out of scope (S07 §8), so this is surfaced loudly for a human.
- `payment_ref` is the Pine order id.

- [ ] **Step 1: Write the failing tests**

`test/fallback-issue.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { makeFallbackHarness } from "./helpers/fallback.js";

async function paid() {
  const h = makeFallbackHarness();
  const id = (await h.exec()).json().payment_id as string;
  h.st.orderStatus = "PROCESSED";
  return { h, id };
}
const get = (h: ReturnType<typeof makeFallbackHarness>, id: string) => h.app.inject({ url: `/payments/${id}` });

describe("fallback_checkout: PROCESSED -> succeeded -> issue exactly once", () => {
  it("F4: succeeded after one /issue call, and repeated refreshes never issue again", async () => {
    const { h, id } = await paid();
    const g1 = await get(h, id);
    expect(g1.statusCode).toBe(200);
    expect(g1.json()).toMatchObject({ status: "succeeded", mode: "fallback_checkout", pine_order_id: "order_1" });
    expect(h.st.issues).toEqual([{ terms_hash: expect.stringMatching(/^sha256:/), payment_ref: "order_1" }]);
    await get(h, id); await get(h, id);
    expect(h.st.issues).toHaveLength(1);
  });
  it("concurrent refreshes still issue once", async () => {
    const { h, id } = await paid();
    await Promise.all([get(h, id), get(h, id), get(h, id)]);
    expect(h.st.issues).toHaveLength(1);
  });
  it("a transient /issue failure keeps the payment pending and the next poll retries", async () => {
    const { h, id } = await paid();
    h.st.issueStatus = 503; h.st.issueBody = { code: "UNAVAILABLE" };
    expect((await get(h, id)).json().status).toBe("pending");
    h.st.issueStatus = 200; h.st.issueBody = { issuance: { simulated_policy_ref: "SIM-1" } };
    expect((await get(h, id)).json().status).toBe("succeeded");
    expect(h.st.issues).toHaveLength(2); // one failed attempt, one success: the insurer is idempotent on payment_ref
  });
  it("409 TERMS_HASH_MISMATCH after capture is a failed receipt with ISSUE_TERMS_HASH_MISMATCH and no retry", async () => {
    const { h, id } = await paid();
    h.st.issueStatus = 409; h.st.issueBody = { error: { code: "TERMS_HASH_MISMATCH", message: "x", details: {} } };
    expect((await get(h, id)).json()).toMatchObject({ status: "failed", failure_code: "ISSUE_TERMS_HASH_MISMATCH" });
    await get(h, id);
    expect(h.st.issues).toHaveLength(1);
  });
  it("409 ALREADY_ISSUED is a failed receipt with ISSUE_ALREADY_ISSUED", async () => {
    const { h, id } = await paid();
    h.st.issueStatus = 409; h.st.issueBody = { error: { code: "ALREADY_ISSUED", message: "x", details: {} } };
    expect((await get(h, id)).json()).toMatchObject({ status: "failed", failure_code: "ISSUE_ALREADY_ISSUED" });
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `pnpm test test/fallback-issue.test.ts`
Expected: FAIL (`PROCESSED` still reports pending and `/issue` is never called).

- [ ] **Step 3: Implement**

`src/insurer.ts`:
```ts
import type { Fetch } from "./http.js";

export type IssueResult = { ok: true } | { ok: false; code: string; retryable: boolean };

export class InsurerClient {
  constructor(private d: { baseUrl: string; fetch: Fetch }) {}

  async issue(i: { quote_ref: string; terms_hash: string; payment_ref: string }): Promise<IssueResult> {
    try {
      const res = await this.d.fetch(`${this.d.baseUrl}/v1/quotes/${encodeURIComponent(i.quote_ref)}/issue`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ terms_hash: i.terms_hash, payment_ref: i.payment_ref }),
      });
      const body = (await res.json().catch(() => null)) as any;
      if (res.status === 200) return { ok: true };
      const code = body?.error?.code ?? body?.code;
      if (res.status === 409 && (code === "TERMS_HASH_MISMATCH" || code === "ALREADY_ISSUED")) return { ok: false, code, retryable: false };
      return { ok: false, code: `HTTP_${res.status}`, retryable: res.status >= 500 || res.status === 429 };
    } catch {
      return { ok: false, code: "UNREACHABLE", retryable: true };
    }
  }
}
```
`src/rails/checkout.ts`: change imports/constructor to
```ts
import type { InsurerClient } from "../insurer.js";
import type { Store } from "../store.js";
  constructor(private d: { config: Config; pine: PineHttp; insurer: InsurerClient; store: Store }) {}
```
Add a `PROCESSED` branch before the final `return { status: "pending" }` in `refresh`:
```ts
      if (status === "PROCESSED") return this.finalise(p);
```
and the method:
```ts
  /** PROCESSED means the customer paid. Issue the policy exactly once, then report succeeded. */
  private async finalise(p: PaymentRow): Promise<RailResult> {
    if (!this.d.store.claimIssue(p.payment_id)) return { status: "pending" }; // another refresh holds the slot
    const res = await this.d.insurer.issue({ quote_ref: p.quote_ref, terms_hash: p.terms_hash, payment_ref: p.pine_order_id! });
    if (res.ok) { this.d.store.updatePayment(p.payment_id, { issue_state: "done" }); return { status: "succeeded" }; }
    if (res.retryable) { this.d.store.updatePayment(p.payment_id, { issue_state: "none" }); return { status: "pending" }; }
    this.d.store.updatePayment(p.payment_id, { issue_state: "rejected" });
    return { status: "failed", failure_code: `ISSUE_${res.code}` };
  }
```
Note: a payment whose slot is `done` is already `succeeded` and terminal, so `refreshByRow` never calls `refresh` for it.

`src/context.ts`: import `InsurerClient`, and build the checkout rail with
```ts
    ? new CheckoutPayRail({ config, pine: pine!, store, insurer: new InsurerClient({ baseUrl: config.insurerSimUrl, fetch: outbound }) })
```

- [ ] **Step 4: Run and expect pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/payments
git commit -m "feat(S07.6): refresh Pine order status and issue the policy exactly once after PROCESSED"
```

---

### Task S07.7a: Sandbox mode (real OTM mandate behind the same interface, non-blocking)

**Files:**
- Modify: `src/mandates.ts`, `src/context.ts`
- Test: `test/sandbox-mode.test.ts`

**Interfaces:**
- Consumes: `PineLabsOnlineP3P.createMandate/getMandate` (p3p-server-sdk; spike §2.4: `POST /mpp/v1/pre-authorize`, `GET /mpp/v1/authorization/{id}`), `P3PPayRail` (already handles `mode:"sandbox"`), `MandateRail`.
- Produces: `SandboxMandates` (`rail:"UPI_OTM"`, `deep_link` = Pine's hosted approval URL, `qr_png_base64: null` because Pine's link is an HTTPS checkout page, not a UPI intent). `PINE_MODE=sandbox` selects it; `Receipt.mode` is `"sandbox"`.

Status: **not blocking the slice.** Mandate creation works live, but OTM approval in the Pine hosted page returns a Pine-side 500 (spike §5.0), so the debit and receipt paths are untested against real Pine. Everything here is written to the same interfaces so it works the day Pine fixes approval. Never reuse a Pine idempotency key for mandate creation (Pine returns 500 on reuse), so each attempt uses a fresh `mandate-<mnd id>` key. The test mobile comes from `PINE_TEST_MOBILE`, is never stored or logged, and Pine's masked echo is discarded.

- [ ] **Step 1: Write the failing test**

`test/sandbox-mode.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { buildServer } from "../src/server.js";
import { Store } from "../src/store.js";
import { makeOutbound } from "../src/http.js";
import { testConfig } from "./helpers/env.js";
import { makeClock } from "./helpers/clock.js";
import { strictAgent } from "./helpers/mock-agent.js";
import { AMOUNT, TERMS_HASH } from "./helpers/fixtures.js";

const PINE = "https://pluraluat.v2.pinepg.in";
const MOBILE = "9000000000"; // placeholder
const env = {
  PINE_MODE: "sandbox", PINE_CLIENT_ID: "id", PINE_CLIENT_SECRET: "sec", PINE_MERCHANT_ID: "m1", GRANTEX_API_KEY: "gx",
  GRANTEX_AGENT_ID: "ag_1", GRANTEX_REDIRECT_URI: "https://payments.example/grantex/callback", PINE_TEST_MOBILE: MOBILE,
};

function setup(mandateStatus: string) {
  const agent = strictAgent();
  const pine = agent.get(PINE);
  const sent: any = {};
  pine.intercept({ path: "/api/auth/v1/token", method: "POST" }).reply(200, { access_token: "t", expires_at: "2099-01-01T00:00:00Z" }).persist();
  pine.intercept({ path: "/mpp/v1/pre-authorize", method: "POST" }).reply((o) => {
    sent.body = JSON.parse(String(o.body));
    return { statusCode: 200, data: {
      payment_method: "OTM", payment_method_reference_id: "v1-sub-1", customer: { customer_id: "c1", mobile_number: "******0000" },
      challenge_url: "https://checkout.example/?token=X&subscription_id=v1-sub-1", status: "PENDING",
      amount: { value: AMOUNT, currency: "INR" }, order_id: "v1-1", validity_in_days: 7, expiry_at: "2026-10-02T00:00:00Z",
    } };
  });
  pine.intercept({ path: "/mpp/v1/authorization/v1-sub-1", method: "GET" }).reply(200, {
    payment_method: "OTM", payment_method_reference_id: "v1-sub-1", status: mandateStatus, payment_status: mandateStatus, amount: { value: AMOUNT, currency: "INR" },
  }).persist();
  const store = new Store(":memory:");
  store.insertConsent({
    consent_id: "con_1", approval_id: "apr_1", terms_hash: TERMS_HASH, max_txn_paise: AMOUNT, expires_at: "2026-09-26T10:00:00Z", return_url: "http://r",
    status: "granted", terms_binding: "local", provider_ref: "r", state: "s", grant_id: "g", grant_token: "grant.jwt", created_at: 1,
  });
  const clock = makeClock();
  const app = buildServer({ config: testConfig(env), store, fetch: makeOutbound(agent), now: clock.now });
  return { app, store, sent };
}

describe("sandbox mode (OTM behind the same interface)", () => {
  it("health reports mode sandbox", async () => {
    const { app } = setup("PENDING");
    // Pine token is intercepted, so the ping succeeds.
    expect((await app.inject({ url: "/health" })).json()).toEqual({ ok: true, mode: "sandbox", pine_reachable: true });
  });
  it("creates a pending OTM mandate with Pine's hosted approval link and stores no mobile number", async () => {
    const { app, store, sent } = setup("PENDING");
    const r = await app.inject({ method: "POST", url: "/mandates", payload: { approval_id: "apr_1", consent_id: "con_1", amount_paise: AMOUNT } });
    expect(r.statusCode).toBe(201);
    const m = r.json();
    expect(m).toMatchObject({ rail: "UPI_OTM", status: "pending", qr_png_base64: null });
    expect(m.mandate_id).toMatch(/^mnd_/);
    expect(m.deep_link).toContain("subscription_id=v1-sub-1");
    expect(sent.body.amount).toEqual({ value: AMOUNT, currency: "INR" });
    expect(sent.body.customer.mobile_number).toBe(MOBILE);
    expect(JSON.stringify(store.getMandate(m.mandate_id))).not.toContain(MOBILE);
  });
  it("GET /mandates/:id maps Pine ACTIVE to active", async () => {
    const { app } = setup("ACTIVE");
    const m = (await app.inject({ method: "POST", url: "/mandates", payload: { approval_id: "apr_1", consent_id: "con_1", amount_paise: AMOUNT } })).json();
    const g = await app.inject({ url: `/mandates/${m.mandate_id}` });
    expect(g.json()).toEqual({ mandate_id: m.mandate_id, status: "active", amount_paise: AMOUNT });
  });
  it("missing PINE_TEST_MOBILE is a clear 503, not a crash", async () => {
    const agent = strictAgent();
    const store = new Store(":memory:");
    store.insertConsent({
      consent_id: "con_1", approval_id: "apr_1", terms_hash: TERMS_HASH, max_txn_paise: AMOUNT, expires_at: "2026-09-26T10:00:00Z", return_url: "http://r",
      status: "granted", terms_binding: "local", provider_ref: "r", state: "s", grant_id: "g", grant_token: "t", created_at: 1,
    });
    const app = buildServer({ config: testConfig({ ...env, PINE_TEST_MOBILE: "" }), store, fetch: makeOutbound(agent), now: makeClock().now });
    const r = await app.inject({ method: "POST", url: "/mandates", payload: { approval_id: "apr_1", consent_id: "con_1", amount_paise: AMOUNT } });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("PINE_TEST_MOBILE_NOT_SET");
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `pnpm test test/sandbox-mode.test.ts`
Expected: FAIL (sandbox currently uses `MockMandates`: the mandate is created locally, no Pine call, `deep_link` is a mock `upi://` link).

- [ ] **Step 3: Implement**

`src/mandates.ts`: add imports `Amount, PaymentGateway, PaymentMethod, PineLabsOnlineP3P` from `p3p-server-sdk`, and types `Config`, `Fetch`; append:
```ts
export class SandboxMandates implements MandateRail {
  constructor(private d: { config: Config; store: Store; fetch: Fetch; now: () => number }) {}

  private server() {
    const { config } = this.d;
    return PineLabsOnlineP3P.create({
      clientId: config.pine.clientId, clientSecret: config.pine.clientSecret, merchantId: config.pine.merchantId,
      env: config.pine.baseUrl as never, realm: config.pine.baseUrl, paymentGateway: PaymentGateway.PineLabsOnline,
      availablePaymentMethods: [PaymentMethod.OTM], fetch: this.d.fetch, maxRetries: 0,
    } as never);
  }

  async create(i: { approval_id: string; consent: ConsentRow; amount_paise: number }): Promise<MandateCreated> {
    const mobile = this.d.config.pine.testMobile;
    if (!mobile) throw new AppError(503, "PINE_TEST_MOBILE_NOT_SET", "PINE_TEST_MOBILE is required for sandbox mandates");
    const id = newId("mnd", this.d.now());
    let m: any;
    try {
      m = await this.server().createMandate({
        paymentMethod: PaymentMethod.OTM, mobileNumber: mobile, amount: new Amount(i.amount_paise, "INR"),
        validityInDays: 7, description: `CoverageOS ${i.approval_id}`, idempotencyKey: `mandate-${id}`,
        merchantMetadata: { approval_id: i.approval_id, terms_hash: i.consent.terms_hash },
      } as never);
    } catch (e) {
      throw new AppError(502, "PINE_MANDATE_FAILED", "Pine mandate creation failed", { upstream_code: typeof (e as any)?.code === "string" ? (e as any).code : null });
    }
    const ref = String(m.mandate_id ?? m.payment_method_reference_id);
    this.d.store.insertMandate({
      mandate_id: id, approval_id: i.approval_id, consent_id: i.consent.consent_id, amount_paise: i.amount_paise,
      rail: "UPI_OTM", status: "pending", provider_ref: ref, created_at: this.d.now(),
    });
    const link = m.challenge?.deep_link ?? m.challenge?.redirect_url ?? m.challenge_url ?? m.redirect_url;
    return { mandate_id: id, rail: "UPI_OTM", status: "pending", deep_link: link, qr_png_base64: null };
  }

  async get(id: string): Promise<MandateState> {
    const row = this.d.store.getMandate(id);
    if (!row) throw new AppError(404, "MANDATE_NOT_FOUND", "mandate not found");
    if (row.status === "pending" && row.provider_ref) {
      try {
        const m: any = await this.server().getMandate(row.provider_ref);
        const s = String(m.payment_status ?? m.status ?? "").toUpperCase();
        const next: MandateStatus | null = /^(ACTIVE|APPROVED|SUCCESS)$/.test(s) ? "active" : /^(FAILED|REJECTED)$/.test(s) ? "failed" : s === "EXPIRED" ? "expired" : null;
        if (next) { this.d.store.updateMandate(id, { status: next }); return { mandate_id: id, status: next, amount_paise: row.amount_paise }; }
      } catch { /* transient: report the stored status */ }
    }
    return { mandate_id: id, status: row.status, amount_paise: row.amount_paise };
  }
}
```
`src/context.ts`: import `SandboxMandates` and replace the `mandates` line with
```ts
  const mandates: MandateRail = config.mode === "fallback_checkout" ? new NoopMandates()
    : config.mode === "sandbox" ? new SandboxMandates({ config, store, fetch: railFetch, now })
    : new MockMandates({ store, now });
```

- [ ] **Step 4: Run and expect pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS. If the SDK parser rejects the recorded shape, align the test reply with the live response shape recorded in the spike README §2.4 (the SDK, not our code, defines what it accepts).

- [ ] **Step 5: Commit**

```bash
git add services/payments
git commit -m "feat(S07.7): sandbox mode with a real OTM mandate behind the same interface"
```

---

### Task S07.7b: Evidence redaction and the live smoke runbook (`@sandbox` tests)

**Files:**
- Create: `src/evidence.ts`, `test/evidence.test.ts`, `test/sandbox/fallback-smoke.sandbox.test.ts`, `test/sandbox/otm-smoke.sandbox.test.ts`, `RUNBOOK.md`

**Interfaces:**
- Consumes: `buildServer`, `loadConfig`, `mintGateToken` (test helper), `RUN_SANDBOX=1` via `pnpm test:sandbox` (excluded from `pnpm test` and `make test`).
- Produces: `redact(value)`, `saveEvidence(name, obj) -> path` writing to gitignored `services/payments/evidence/`, and two manual tests tagged `@sandbox`. Acceptance test 7 is the fallback smoke plus the OTM smoke.

Decision: the interfaces sheet forbids captured Pine responses in the repo, so the receipt evidence stays under gitignored `services/payments/evidence/`, not `docs/demo/evidence/` as S07 §7 originally said. Copy a stripped receipt into `docs/demo/evidence/` by hand only if the team decides to, after reviewing it.

- [ ] **Step 1: Write the failing test**

`test/evidence.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { redact, saveEvidence } from "../src/evidence.js";

describe("evidence redaction", () => {
  it("strips secrets, masks phone-like fields and drops checkout URL queries, keeps ids", () => {
    const out = redact({
      payment_id: "pay_1", pine_order_id: "order_1", terms_hash: "sha256:abc", status: "succeeded",
      gate_token: "a.b", grant_token: "jwt", client_secret: "s", authorization: "Bearer x", GRANTEX_API_KEY: "k",
      mobile_number: "9000000000", checkout_url: "https://checkout.example/pay?token=SECRET&x=1",
      nested: { access_token: "t", vpa: "someone@bank", token_id: "tok_1" },
    }) as any;
    expect(out).toMatchObject({ payment_id: "pay_1", pine_order_id: "order_1", terms_hash: "sha256:abc", status: "succeeded" });
    for (const k of ["gate_token", "grant_token", "client_secret", "authorization", "GRANTEX_API_KEY"]) expect(out[k]).toBe("<redacted>");
    expect(out.mobile_number).toBe("******0000");
    expect(out.checkout_url).toBe("https://checkout.example/pay");
    expect(out.nested).toEqual({ access_token: "<redacted>", vpa: "********bank", token_id: "tok_1" });
    expect(JSON.stringify(out)).not.toMatch(/SECRET|9000000000/);
  });
  it("saveEvidence writes redacted JSON under the gitignored evidence dir", () => {
    const p = saveEvidence("unit-test-evidence", { grant_token: "jwt", ok: true });
    expect(p).toContain("/evidence/");
    const j = JSON.parse(readFileSync(p, "utf8"));
    expect(j).toMatchObject({ grant_token: "<redacted>", ok: true });
    expect(typeof j.recorded_at).toBe("string");
    rmSync(p);
    expect(existsSync(p)).toBe(false);
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `pnpm test test/evidence.test.ts`
Expected: FAIL (cannot resolve `../src/evidence.js`).

- [ ] **Step 3: Implement**

`src/evidence.ts` (same redaction rules as the spike runner):
```ts
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SECRET_KEY = /token|secret|authorization|api[-_]?key|password|code_verifier/i;
const PII_KEY = /mobile|phone|vpa|email|first_name|last_name|address|card_number|pan/i;

export function redact(v: unknown, key = ""): unknown {
  if (Array.isArray(v)) return v.map((x) => redact(x, key));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redact(x, k)]));
  if (typeof v === "string") {
    if (/url$/i.test(key)) return v.split("?")[0]; // checkout URLs carry a bearer-like token= query
    if (SECRET_KEY.test(key) && !/_id$|^token_id$|challenge/i.test(key)) return "<redacted>";
    if (PII_KEY.test(key)) return v.length > 4 ? `${"*".repeat(v.length - 4)}${v.slice(-4)}` : "****";
  }
  return v;
}

const DIR = fileURLToPath(new URL("../evidence/", import.meta.url));

export function saveEvidence(name: string, obj: unknown): string {
  mkdirSync(DIR, { recursive: true });
  const file = `${DIR}${name}.json`;
  writeFileSync(file, JSON.stringify({ recorded_at: new Date().toISOString(), ...(redact(obj) as object) }, null, 2));
  return file;
}
```

- [ ] **Step 4: Write the manual smoke tests**

`test/sandbox/fallback-smoke.sandbox.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import http from "node:http";
import { buildServer } from "../../src/server.js";
import { loadConfig } from "../../src/config.js";
import { saveEvidence } from "../../src/evidence.js";
import { mintGateToken } from "../helpers/token.js";
import { termsHash } from "@coverageos/contracts";

const RUN = process.env.RUN_SANDBOX === "1" && process.env.PINE_MODE === "fallback_checkout";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!RUN)("@sandbox fallback_checkout live smoke (manual, see RUNBOOK.md)", () => {
  it("consent -> no-op mandate -> execute -> customer pays at Pine checkout -> succeeded -> policy issued once", async () => {
    // Stand-in insurer-sim /issue (S10 owns the real one); records calls so we can assert exactly-once.
    const issues: unknown[] = [];
    const sim = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => { issues.push(JSON.parse(raw || "{}")); res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ issuance: { simulated_policy_ref: "SIM-SMOKE" } })); });
    });
    await new Promise<void>((r) => sim.listen(0, "127.0.0.1", r));
    const simOrigin = `http://127.0.0.1:${(sim.address() as { port: number }).port}`;

    const config = loadConfig({ ...process.env, INSURER_SIM_URL: simOrigin });
    const app = buildServer({ config });
    await app.listen({ port: config.port, host: "127.0.0.1" });
    const amount = Number(process.env.SMOKE_AMOUNT_PAISE ?? 2_450_000);
    const quoteRef = `Q-SMOKE-${Date.now()}`;
    const hash = termsHash({ smoke: quoteRef });
    const call = (method: string, url: string, body?: unknown) =>
      app.inject({ method: method as never, url, ...(body ? { payload: body as never } : {}) });

    try {
      const consent = (await call("POST", "/consents", {
        approval_id: "apr_SMOKE", max_txn_paise: amount, terms_hash: hash,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(), return_url: "http://localhost:3000/return",
      })).json();
      console.log(`\nApprove the consent in a browser (needs the principal's passkey):\n  ${consent.consent_url}\nThen finish with either the HTTPS callback, or:\n  curl -X POST http://127.0.0.1:${config.port}/consents/${consent.consent_id}/exchange -H 'content-type: application/json' -d '{"code":"<code from the address bar>"}'\n`);
      for (let i = 0; i < 150; i++) {
        if ((await call("GET", `/consents/${consent.consent_id}`)).json().status === "granted") break;
        await sleep(2_000);
      }
      expect((await call("GET", `/consents/${consent.consent_id}`)).json().status).toBe("granted");

      const mandate = (await call("POST", "/mandates", { approval_id: "apr_SMOKE", consent_id: consent.consent_id, amount_paise: amount })).json();
      expect(mandate).toEqual({ mandate_id: "checkout", rail: "CHECKOUT", status: "active" });

      const exp = Math.floor(Date.now() / 1000) + 120;
      const gate_token = mintGateToken({ approval_id: "apr_SMOKE", terms_hash: hash, quote_ref: quoteRef, amount_paise: amount, exp }, config.gateSecret);
      const exec = await call("POST", "/payments/execute", {
        approval_id: "apr_SMOKE", gate_token, quote_ref: quoteRef, pay_url: `${simOrigin}/v1/quotes/${quoteRef}/pay`,
        amount_paise: amount, terms_hash: hash, idempotency_key: `smoke-${quoteRef}`,
      });
      expect(exec.statusCode).toBe(202);
      const pending = exec.json();
      console.log(`\nOpen this checkout URL and pay with Pine's UAT test card (see RUNBOOK.md, never a real card):\n  ${pending.checkout_url}\n`);

      let receipt = pending;
      for (let i = 0; i < 90 && receipt.status === "pending"; i++) {
        await sleep(2_000);
        receipt = (await call("GET", `/payments/${pending.payment_id}`)).json();
      }
      const evidencePath = saveEvidence("fallback-checkout-receipt", { receipt, issue_calls: issues.length, mode: config.mode });
      console.log(`evidence -> ${evidencePath}`);
      expect(receipt).toMatchObject({ status: "succeeded", mode: "fallback_checkout", amount_paise: amount });
      expect(issues).toHaveLength(1);
    } finally {
      await app.close();
      await new Promise((r) => sim.close(r));
    }
  });
});
```
`test/sandbox/otm-smoke.sandbox.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { buildServer } from "../../src/server.js";
import { loadConfig } from "../../src/config.js";
import { saveEvidence } from "../../src/evidence.js";
import { mintGateToken } from "../helpers/token.js";

const RUN = process.env.RUN_SANDBOX === "1" && process.env.PINE_MODE === "sandbox";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// NOT BLOCKING: OTM approval currently returns a Pine-side 500 (spike §5.0). The test records how far it got and skips the pay step.
describe.skipIf(!RUN)("@sandbox OTM live smoke (manual, non-blocking)", () => {
  it("consent -> real OTM mandate -> (if approved) P3P execute against a running insurer-sim in sandbox mode", async (ctx) => {
    const config = loadConfig(process.env);
    const app = buildServer({ config });
    await app.listen({ port: config.port, host: "127.0.0.1" });
    const amount = Number(process.env.SMOKE_AMOUNT_PAISE ?? 2_450_000);
    const quoteRef = process.env.SMOKE_QUOTE_REF ?? "";
    const hash = process.env.SMOKE_TERMS_HASH ?? "";
    const call = (method: string, url: string, body?: unknown) => app.inject({ method: method as never, url, ...(body ? { payload: body as never } : {}) });
    try {
      const consent = (await call("POST", "/consents", {
        approval_id: "apr_SMOKE", max_txn_paise: amount, terms_hash: hash || `sha256:${"0".repeat(64)}`,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(), return_url: "http://localhost:3000/return",
      })).json();
      console.log(`Approve: ${consent.consent_url}\nThen POST /consents/${consent.consent_id}/exchange {"code": "..."}`);
      for (let i = 0; i < 150 && (await call("GET", `/consents/${consent.consent_id}`)).json().status !== "granted"; i++) await sleep(2_000);
      const mandate = (await call("POST", "/mandates", { approval_id: "apr_SMOKE", consent_id: consent.consent_id, amount_paise: amount })).json();
      expect(mandate.status).toBe("pending");
      console.log(`Approve the mandate in the Pine hosted page: ${String(mandate.deep_link).split("?")[0]}?... (full link is in the API response)`);
      let status = "pending";
      for (let i = 0; i < 100 && status === "pending"; i++) { await sleep(3_000); status = (await call("GET", `/mandates/${mandate.mandate_id}`)).json().status; }
      saveEvidence("otm-mandate", { mandate: { ...mandate, deep_link: undefined }, final_status: status });
      if (status !== "active") ctx.skip(); // expected today: Pine-side 500 on OTM approval
      const exp = Math.floor(Date.now() / 1000) + 120;
      const gate_token = mintGateToken({ approval_id: "apr_SMOKE", terms_hash: hash, quote_ref: quoteRef, amount_paise: amount, exp }, config.gateSecret);
      const exec = await call("POST", "/payments/execute", {
        approval_id: "apr_SMOKE", gate_token, quote_ref: quoteRef, pay_url: `${config.insurerSimUrl}/v1/quotes/${quoteRef}/pay`,
        amount_paise: amount, terms_hash: hash, idempotency_key: `otm-${quoteRef}-${Date.now()}`,
      });
      saveEvidence("pine-sandbox-receipt", { http_status: exec.statusCode, receipt: exec.json() });
      expect(exec.json()).toMatchObject({ status: "succeeded", mode: "sandbox" });
    } finally {
      await app.close();
    }
  });
});
```

- [ ] **Step 5: Write `RUNBOOK.md`**

`services/payments/RUNBOOK.md`:
```markdown
# S07 live smoke runbook (manual, needs keys)

Nothing here runs in `make test`. Output goes to `services/payments/evidence/` (gitignored). Never commit it, and never paste a token, checkout URL or card number into an issue or PR.

## Prerequisites
- Repo-root `.env` with `PINE_CLIENT_ID`, `PINE_CLIENT_SECRET`, `PINE_MERCHANT_ID`, `GRANTEX_API_KEY`, `GRANTEX_AGENT_ID`, `GATE_HMAC_SECRET`, `GRANTEX_REDIRECT_URI` (an HTTPS URL registered on the Grantex agent), optional `GRANTEX_PRINCIPAL_ID`.
- One passkey registered for the principal (Grantex account is live mode): see `spike/grantex-passkey-console.js`.
- Register the redirect URI on the agent once: `node --env-file=../../.env spike/grantex-consent.mjs` does it and prints a consent URL you can ignore.
- Pine's UAT test card details: https://www.pinelabs.com/docs/online-payments/test-card-details (the 3-D Secure OTP is not published; the spike found `123456` worked in UAT). Use only test cards.

## A. `fallback_checkout` (proven live 2026-09-20)
1. `cd services/payments && PINE_MODE=fallback_checkout pnpm test:sandbox --dir test/sandbox fallback-smoke` (loads `.env` via `node --env-file` if you export it first: `set -a; . ../../.env; set +a`).
2. The test prints a Grantex consent URL. Open it, approve with the passkey. If your callback is HTTPS-tunnelled to :8100, you are done; otherwise copy `code` from the address bar of the landing page and run the printed `curl -X POST .../consents/<id>/exchange` command.
3. The test creates the no-op mandate, mints a gate token, calls `POST /payments/execute` and prints a checkout URL. Expect HTTP 202 and a pending receipt.
4. Open the checkout URL, pay with the UAT test card, complete the 3-D Secure page.
5. The test polls `GET /payments/:id` every 2 s for 180 s. Expected: `succeeded`, one `/issue` call.
6. Evidence: `services/payments/evidence/fallback-checkout-receipt.json` (secrets stripped, checkout URL query removed). Failure signs: order stays `ATTEMPTED` (card declined, retry on the same order), `PINE_AUTH_FAILED` (keys), `GRANTEX_ERROR` with `INVALID_SCOPE` (agent scopes).

## B. `sandbox` (OTM, NOT blocking)
1. `PINE_MODE=sandbox PINE_TEST_MOBILE=<test mobile> SMOKE_QUOTE_REF=<ref> SMOKE_TERMS_HASH=<sha256:..> pnpm test:sandbox --dir test/sandbox otm-smoke` with the insurer-sim running in sandbox mode.
2. Same consent step. The mandate is created (PENDING). Opening Pine's approval page currently fails with a Pine-side 500 (open with Pine). If it ever reaches ACTIVE, the test executes the P3P cycle and writes `evidence/pine-sandbox-receipt.json`; otherwise it records `evidence/otm-mandate.json` and skips.

## Decision date
If OTM approval is not fixed by 24 Sep, the demo runs `fallback_checkout`; stage fallback for consent is `PINE_MODE=mock`.
```

- [ ] **Step 6: Run and expect pass**

Run: `pnpm test && pnpm typecheck && RUN_SANDBOX= pnpm test:sandbox`
Expected: `pnpm test` PASS including `evidence.test.ts`. `pnpm test:sandbox` without `RUN_SANDBOX=1` and `PINE_MODE` reports both smoke suites as skipped (not failed). Then, only when keys exist, run runbook section A once and record the outcome in the PR description.

- [ ] **Step 7: Commit**

```bash
git add services/payments
git commit -m "test(S07.7): evidence redaction, live smoke tests tagged sandbox and the runbook"
```

---

## S07 exit checklist

- [ ] `pnpm --filter @coverageos/payments test` and `pnpm typecheck` green; `make test` and `make contracts-check` green.
- [ ] Acceptance map: every row has a named passing test (AT7 and the live smoke run manually and are recorded in the PR).
- [ ] `grep -rn "console.log" services/payments/src` returns nothing (the smoke tests print consent and checkout URLs to the terminal only).
- [ ] No secrets, phone numbers or card numbers in the diff.

## Self-review record

- **Spec coverage.**
  - S07 §2 endpoints: consents (S07.3a), mandates (S07.3b), execute (S07.5a), `GET /payments/:id` (S07.5b), webhooks (S07.5c), health (S07.2a and rail `ping`). `GET /mandates/:id` is in S07.3b.
  - Modes: mock (S07.5a), `fallback_checkout` (S07.6a and S07.6b), sandbox (S07.7a).
  - Acceptance 1 to 7 and F1 to F7 are mapped in the table at the top, each to a named test.
  - Interfaces sheet §4.2 behaviours are all covered: mandate no-op, 422 cap in every mode, 202 pending with `checkout_url`, no outbound on a bad token, idempotent replay without a second order, refresh mapping with `failure_code`, `/issue` once.
- **Placeholder scan.** No TBD or "similar to" steps. The only deliberate stand-in is the mock Pine response shapes (inferred from the SDK parsers and flagged UNVERIFIED by the spike).
- **Name consistency.**
  - `PayRail {needsMandate, pollOnExecute, execute, refresh, ping}` is introduced in S07.5a and completed in S07.5b. `P3PPayRail` and `CheckoutPayRail` both implement the final shape.
  - `PaymentService.get/refreshByRow` are used by the routes (S07.5b) and webhooks (S07.5c).
  - `AppContext` gains `store` (2b), `fake`, `grantex`, `railFetch` (2c), `consents` (3a), `mandates` (3b), `rail`, `payments` (5a). Test helpers `makeClock`, `strictAgent`, `spyOrigin`, `mintGateToken`, `readyApproval`, `makeHarness`, `makeFallbackHarness` are each defined before first use.
  - Env names match the spike runner (`PINE_*`, `GRANTEX_*`, `GATE_HMAC_SECRET`, `PINE_MODE`), with `PINELABS_*` aliases.
- **Ambiguities resolved.**
  - The gate-vector file is exactly S06.3's list of 13 `{name, token, verify_secret, now_s, expect}` cases; S07 copies it and never regenerates it. The verifier checks payload shape before the signature so `malformed_payload_not_json` gives `malformed`.
  - `succeeded` in checkout mode means paid and issued.
  - Evidence goes to gitignored `services/payments/evidence/` (interfaces sheet) instead of `docs/demo/evidence/` (S07 §7).
  - `GET /payments/:id` answers 202 while pending.
  - `pay_url` is restricted to the insurer-sim origin and quote path (SSRF guard, not in the spec).
  - Sandbox `qr_png_base64` is `null` because Pine's approval link is an HTTPS page, not a UPI intent.
- **Unresolved.**
  - Real response shapes for `/mpp/v1/token`, `/mpp/v1/debit` and `getMandate` (UNVERIFIED until Pine fixes OTM approval).
  - Whether Grantex budget allocation accepts the API key as bearer (assumed from the SDK and the spike's live run).
  - The insurer-sim merchant route (S10) must build the challenge `resource` as `/v1/quotes/<ref>/pay?terms_hash=<hash>` for the agent-side guard to pass.
