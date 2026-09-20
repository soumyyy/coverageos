# S10: Insurer-sim (simulated insurer and P3P merchant) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Fastify service on :8200 that plays the insurer honestly labelled "simulated": it rebuilds final terms from the corpus and quotes, applies one documented scenario mutation, holds the quote under a `quote_ref`, acts as the P3P merchant (mock or `p3p-server-sdk`), and issues a simulated policy once paid.

**Architecture:** Small modules under `services/insurer-sim/src`:
- `config.ts`, `context.ts`, `errors.ts`, `types.ts`: env, shared state, error envelope, shared types.
- `corpus.ts`: loads products and quotes (`fixtures/corpus_min` now, `corpus/` once S02 verifies terms).
- `store.ts`: in-memory Maps persisted to `data/insurer_sim.json`.
- `terms.ts`: TS port of the S06 ComparableTerms builder (product-derived fields only).
- `scenarios.ts`: pure scenario engine.
- `quotes.ts`, `validate.ts`, `issuance.ts`: services.
- `merchant/`: `mock.ts` (local 402 verifier) and `sandbox.ts` (`p3p-server-sdk`).
- `routes/`: one file per route group.

**Tech Stack:** TypeScript strict (NodeNext), Fastify 5, vitest 2, `@coverageos/contracts` (types and `termsHash`), `p3p-server-sdk@1.3.0` (sandbox mode), `p3p-client-sdk@1.3.0` (dev only, sandbox stub test).

**Spec:** `docs/specs/sections/S10-insurer-sim.md`; binding seams in `docs/plans/sections/rail-slice-interfaces.md` (new `/issue` and `/issuance` routes win over the section spec); ComparableTerms logic from `docs/specs/sections/S06-approval-gate.md` §3; proven merchant code in `services/payments/spike/merchant.mjs` and `local-402-proof.mjs`.

## Global Constraints

- TypeScript strict. No `any` in `src/`. Narrow with type guards; cast only at the JSON boundary.
- Money is integer paise everywhere. Percent maths uses integer basis points: `scaleBp(paise, bp) = floor((paise*bp + 5000)/10000)`.
- The sim knows nothing about the identity vault. It accepts tokens only (`MEMBER_NN`, `POLICY_NN`) and rejects anything else with 422 `NOT_A_TOKEN`.
- Every response labels itself simulated: header `X-CoverageOS-Source: simulated_insurer` on all responses, and `source_type: "simulated_insurer"` in every success body (already a `FinalTerms` field).
- Errors use the shared envelope `{"error":{"code","message","details"}}`. The 402 challenge is the one exception: it is the P3P problem-details body.
- `FinalTerms` in core is `extra="forbid"`, so no extra fields may be added to a `FinalTerms` body. Scenario notes travel in `underwriting_note` (for `scenario_not_applicable` and the port loading) and in the headers `X-Sim-Scenario`, `X-Sim-Scenario-Requested`, `X-Sim-Scenario-Note`.
- Product-derived fields are never echoed from `context`. Continuity-derived fields (`member_tokens`, `members[*]` including effective co-pay and remaining waits, `credits_carried`, `cumulative_bonus_paise`) are copied from `context`, which is the approved `ComparableTerms` the gate holds (S06's `QuoteRequest.for_approval`). No request body carries anything else.
- TDD, one commit per task, plain commit messages, no co-author line, no mention of AI tools. Work on a feature branch, never on `master`. `make test` and `make contracts-check` pass before a task is reported done.
- No secrets, phone numbers, card numbers or captured Pine responses in the repo. Tests use the placeholder token `PHONE_01` as the credential `source`. The one exception is the placeholder mobile the SDK client needs in the stub test (Task S10.4c), copied from the spike proof.
- Owned paths only: `services/insurer-sim/**` and `docs/demo/scenarios.md`. Fixtures under `fixtures/` are read, never edited.

### Environment (read by `src/config.ts`)

| Variable | Default | Meaning |
|---|---|---|
| `INSURER_SIM_PORT` | `8200` | listen port |
| `INSURER_SIM_PUBLIC_URL` | `http://localhost:8200` | base of `pay_url` |
| `INSURER_SIM_DATA_FILE` | `<repo>/data/insurer_sim.json` | `""` or `memory` disables persistence |
| `DEMO_MODE` | unset | `1` enables `/v1/_scenario` (otherwise 404) |
| `PINE_MODE` | `mock` | `mock`, `sandbox`, `fallback_checkout`; `merchant_mode` mirrors it |
| `SIM_SCENARIO` | `match` | initial scenario |
| `SIM_CORPUS` | `min` | `min` (`fixtures/corpus_min`) or `verified` (`corpus/`) |
| `MOCK_MERCHANT_SECRET` | `insurer-sim-mock-secret` | HMAC key of the mock challenge |
| `PINE_CLIENT_ID`, `PINE_CLIENT_SECRET`, `PINE_MERCHANT_ID` | unset | sandbox mode |
| `GRANTEX_API_KEY`, `GRANTEX_AGENT_ID`, `GRANTEX_BASE_URL` | unset, unset, `https://api.grantex.dev` | optional Grantex enforcement in sandbox mode |

### Decisions taken where the specs are silent

1. **Corpus has no Room Rent Modification cover.** `fixtures/corpus_min` products have `optional_covers: []`, so `room_rent_modified` could never apply. The sim applies `config/fixture_overlays.json` (owned by S10, only in `min` layout) which adds that cover to `test-flagship`. Overlays never touch fields that enter `ComparableTerms`, so the hash parity with S06 is unaffected. When S02 supplies verified terms the overlay is not loaded.
2. **Where the `scenario_not_applicable` note goes.** `FinalTerms` has no notes field and forbids extras, so the note is `underwriting_note = "scenario_not_applicable: <scenario> <reason>"` plus the `X-Sim-Scenario*` headers.
3. **Band boundaries are half-open** (`si_min <= SI < si_max`, `null` max means unbounded), matching the adjacent-band shape in `fixtures/corpus_min/test-legacy.json`. Sublimits use the same rule. S06 vectors govern; if they disagree, change the TS.
4. **The product-derived half is S06's `assemble_comparable_terms`, ported** (Task S10.2): keep a co-pay rule when `mandatory` or its trigger is not `optional_opted` (an optional rule is always dropped; `quote.opted_covers` is not consulted); deductible from the mandatory deductible option, not from the quote; room-rent band and sublimits selected at the sum insured, lists sorted. Effective co-pay and remaining waits are continuity-derived and are copied from `context`, not recomputed.
5. **`GET /v1/proposals/:id/final-terms` applies the scenario in force at fetch time**, so the hero flow works: create the proposal, flip the scenario, fetch the final terms. The quote under that proposal's `quote_ref` is overwritten on each fetch until it is issued, then frozen.
6. **Loaded member for `port_underwriting_loading`** is `MEMBER_02` (spec), overridable via `overrides.loaded_member_token`; if that member is not on the policy the scenario is not applicable.
7. **`policy_type` comes from the quote**, `uin` and `insurer_id` from the product (`buildComparableTerms`).
9. **Request bodies are unchanged from S10 spec section 2.** `context` is the approved `ComparableTerms` (`model_dump`). The sim reads only `member_tokens`, `members`, `credits_carried` and `cumulative_bonus_paise` from it and ignores every other field. `period_start` comes from the request body.
8. **`quote_ref` and `proposal_id` are random** (`qr_` / `prop_` plus 12 upper-case hex), so repeated demo runs never hit `ALREADY_ISSUED`.

## File map

```
services/insurer-sim/package.json               (modify: deps, scripts)
services/insurer-sim/tsconfig.json              (modify: paths, types)
services/insurer-sim/vitest.config.ts
services/insurer-sim/config/fixture_overlays.json
services/insurer-sim/src/types.ts
services/insurer-sim/src/errors.ts
services/insurer-sim/src/config.ts
services/insurer-sim/src/corpus.ts
services/insurer-sim/src/store.ts
services/insurer-sim/src/context.ts
services/insurer-sim/src/terms.ts
services/insurer-sim/src/scenarios.ts
services/insurer-sim/src/validate.ts
services/insurer-sim/src/quotes.ts
services/insurer-sim/src/issuance.ts
services/insurer-sim/src/merchant/types.ts
services/insurer-sim/src/merchant/common.ts
services/insurer-sim/src/merchant/mock.ts
services/insurer-sim/src/merchant/sandbox.ts
services/insurer-sim/src/merchant/index.ts
services/insurer-sim/src/routes/health.ts
services/insurer-sim/src/routes/scenario.ts
services/insurer-sim/src/routes/quotes.ts
services/insurer-sim/src/routes/issuance.ts
services/insurer-sim/src/routes/pay.ts
services/insurer-sim/src/server.ts              (modify)
services/insurer-sim/src/main.ts                (modify)
services/insurer-sim/test/helpers.ts
services/insurer-sim/test/health.test.ts        (modify)
services/insurer-sim/test/corpus.test.ts
services/insurer-sim/test/store.test.ts
services/insurer-sim/test/terms.test.ts
services/insurer-sim/test/vectors/comparable_terms_vectors.copy.json   (only if S06 file not merged)
services/insurer-sim/test/scenarios.test.ts
services/insurer-sim/test/quotes.test.ts
services/insurer-sim/test/scenario-route.test.ts
services/insurer-sim/test/issuance.test.ts
services/insurer-sim/test/pay.test.ts
services/insurer-sim/test/pay-sandbox.test.ts
docs/demo/scenarios.md
```

**Prerequisites:** S00 merged (`packages/contracts`, `fixtures/corpus_min`, `fixtures/api/ComparableTerms.json`, `fixtures/hash_vectors.json`). S06.1 emits `fixtures/comparable_terms_vectors.json`; Task S10.2 handles both cases.

### Acceptance map

| Spec test | Named vitest test |
|---|---|
| 1. `match` hash equals core's | `terms.test.ts > "S06 vectors: <name> product half, merge and terms_hash match"` (one per vector), `terms.test.ts > "reproduces the hero vector byte for byte (match hash)"`, `quotes.test.ts > "match: proposal final-terms hash equals the shared vector hash"` |
| 2. mutation = documented field changes | `scenarios.test.ts > "each mutation changes exactly the documented fields against match"` |
| 3. `room_rent_modified` on renew | `quotes.test.ts > "room_rent_modified on a renewal returns match terms with scenario_not_applicable"`, plus unit cases in `scenarios.test.ts` |
| 4. wrong hash, no 402 | `pay.test.ts > "wrong terms hash returns 409 and never issues a 402"` |
| 5. mock P3P cycle | `pay.test.ts > "mock-mode cycle completes and returns a Payment-Receipt and issuance"` |
| 6. `PUT /v1/_scenario` 404 without `DEMO_MODE` | `scenario-route.test.ts > "PUT /v1/_scenario returns 404 when DEMO_MODE is unset"` |
| new: issue and issuance | `issuance.test.ts` (7 tests, listed in Task S10.4a) |
| new: sandbox mode | `pay-sandbox.test.ts` |

---

### Task S10.1: Skeleton, corpus loader, quote store

**Files:**
- Modify: `services/insurer-sim/package.json`, `tsconfig.json`, `src/server.ts`, `src/main.ts`, `test/health.test.ts`
- Create: `vitest.config.ts`, `config/fixture_overlays.json`, `src/types.ts`, `src/errors.ts`, `src/config.ts`, `src/corpus.ts`, `src/store.ts`, `src/context.ts`, `src/routes/health.ts`, `test/helpers.ts`, `test/corpus.test.ts`, `test/store.test.ts`

**Interfaces:**
- Consumes: `@coverageos/contracts` types; `fixtures/corpus_min/*.json`, `fixtures/corpus_min/quotes/*.json`.
- Produces (used by every later task):
  - `loadConfig(env?, overrides?) -> SimConfig`.
  - `SimError(status, code, message, details?)`, `errorBody(code, message, details?)`.
  - `loadCorpus({repoRoot, source}) -> Corpus`, `findQuote(corpus, product_id, persona_id, si)`, `optionalCovers(product)`.
  - `SimStore` with `putQuote/getQuote/putProposal/getProposal/putIssuance/getIssuance`.
  - `createContext(config) -> SimContext`, `buildServer(overrides?) -> FastifyInstance`.
  - `GET /health -> {ok, scenario, merchant_mode, corpus, source_type}`.

- [ ] **Step 1: Install dependencies and update package files**

```bash
cd /Users/soumya/Developer/cos-plan-rail
pnpm --filter @coverageos/insurer-sim add @coverageos/contracts@workspace:*
```

Replace `services/insurer-sim/package.json` scripts with:

```json
"scripts": {
  "dev": "tsx watch src/main.ts",
  "start": "tsx src/main.ts",
  "test": "vitest run",
  "typecheck": "tsc --noEmit"
}
```

Replace `services/insurer-sim/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022", "module": "NodeNext", "moduleResolution": "NodeNext",
    "strict": true, "esModuleInterop": true, "skipLibCheck": true, "noEmit": true,
    "types": ["node"],
    "baseUrl": ".",
    "paths": { "@coverageos/contracts": ["../../packages/contracts/src/index.ts"] }
  },
  "include": ["src", "test", "vitest.config.ts"]
}
```

Create `services/insurer-sim/vitest.config.ts` (the alias keeps tests independent of workspace symlink resolution):

```ts
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@coverageos/contracts": fileURLToPath(new URL("../../packages/contracts/src/index.ts", import.meta.url)),
    },
  },
  test: { include: ["test/**/*.test.ts"] },
});
```

- [ ] **Step 2: Write the failing tests**

`test/helpers.ts`:

```ts
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import type { SimConfig } from "../src/config.js";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export function fixture<T>(rel: string): T {
  return JSON.parse(readFileSync(resolve(REPO, rel), "utf8")) as T;
}

export const FIXED_NOW = new Date("2026-09-25T10:00:00.000Z");

export function testServer(over: Partial<SimConfig> = {}): FastifyInstance {
  return buildServer({ dataFile: null, demoMode: true, merchantMode: "mock", now: () => FIXED_NOW, ...over });
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Paths of leaves that differ between two JSON values, e.g. ["premium_paise", "room_rent.bands[0].kind"]. */
export function leafDiff(a: unknown, b: unknown, path = ""): string[] {
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return a.flatMap((x, i) => leafDiff(x, b[i], `${path}[${i}]`));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    return keys.flatMap((k) => leafDiff(a[k], b[k], path ? `${path}.${k}` : k));
  }
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [path];
}
```

`test/health.test.ts` (replace):

```ts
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
```

`test/corpus.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadCorpus, findQuote, optionalCovers } from "../src/corpus.js";
import { REPO, fixture } from "./helpers.js";

describe("corpus loader", () => {
  const corpus = loadCorpus({ repoRoot: REPO, source: "min" });

  it("loads the three fixture products and six quotes", () => {
    expect([...corpus.products.keys()].sort()).toEqual(["test-flagship", "test-legacy", "test-other"]);
    expect(corpus.quotes).toHaveLength(6);
  });

  it("finds a quote by product, persona and sum insured", () => {
    const q = findQuote(corpus, "test-flagship", "persona_a", 100_000_000);
    expect(q?.premium_paise).toBe(5_200_000);
    expect(findQuote(corpus, "test-flagship", "persona_a", 1)).toBeUndefined();
    expect(findQuote(corpus, "test-flagship", "persona_zzz", 100_000_000)).toBeUndefined();
  });

  it("applies the fixture overlay: only test-flagship gets a Room Rent Modification cover", () => {
    expect(optionalCovers(corpus.products.get("test-flagship")!).some((c) => /room rent modification/i.test(c))).toBe(true);
    expect(optionalCovers(corpus.products.get("test-legacy")!)).toEqual([]);
  });

  it("verified layout loads only tier_a_verified products from corpus/products/*/terms.verified.json", () => {
    const root = mkdtempSync(join(tmpdir(), "sim-corpus-"));
    const base = fixture<Record<string, unknown>>("fixtures/corpus_min/test-flagship.json");
    for (const [id, verified] of [["p-ok", true], ["p-bad", false]] as const) {
      mkdirSync(join(root, "corpus", "products", id), { recursive: true });
      writeFileSync(join(root, "corpus", "products", id, "terms.verified.json"),
        JSON.stringify({ ...base, product_id: id, tier_a_verified: verified }));
    }
    mkdirSync(join(root, "corpus", "quotes", "p-ok"), { recursive: true });
    writeFileSync(join(root, "corpus", "quotes", "p-ok", "q1.json"),
      JSON.stringify({ ...fixture<Record<string, unknown>>("fixtures/corpus_min/quotes/q_test-flagship_10L.json"), product_id: "p-ok" }));
    const c = loadCorpus({ repoRoot: root, source: "verified" });
    expect([...c.products.keys()]).toEqual(["p-ok"]);
    expect(c.quotes).toHaveLength(1);
  });

  it("throws when the corpus is empty", () => {
    const root = mkdtempSync(join(tmpdir(), "sim-empty-"));
    expect(() => loadCorpus({ repoRoot: root, source: "verified" })).toThrow(/corpus is empty/);
  });
});
```

`test/store.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SimStore } from "../src/store.js";
import type { StoredQuote } from "../src/types.js";

const quote = { quote_ref: "qr_AAAAAAAAAAAA" } as StoredQuote;

describe("SimStore", () => {
  it("keeps quotes in memory when no file is configured", () => {
    const s = new SimStore(null);
    s.putQuote(quote);
    expect(s.getQuote("qr_AAAAAAAAAAAA")).toEqual(quote);
    expect(s.getQuote("nope")).toBeUndefined();
  });

  it("persists to the data file and reloads after a restart", () => {
    const file = join(mkdtempSync(join(tmpdir(), "sim-store-")), "nested", "insurer_sim.json");
    const a = new SimStore(file);
    a.putQuote(quote);
    a.putProposal({ proposal_id: "prop_A", quote_ref: "qr_AAAAAAAAAAAA", request: {} as never });
    expect(existsSync(file)).toBe(true);
    const b = new SimStore(file);
    expect(b.getQuote("qr_AAAAAAAAAAAA")).toEqual(quote);
    expect(b.getProposal("prop_A")?.quote_ref).toBe("qr_AAAAAAAAAAAA");
  });
});
```

- [ ] **Step 3: Run and expect failure**

Run: `cd services/insurer-sim && pnpm test`
Expected: FAIL (`Cannot find module '../src/corpus.js'`, `../src/store.js`; `helpers.ts` fails on `buildServer` overrides).

- [ ] **Step 4: Implement**

`src/types.ts`:

```ts
import type { Action, CreditType, FinalTerms, MemberTerms } from "@coverageos/contracts";

export const SCENARIOS = ["match", "room_rent_modified", "port_underwriting_loading", "version_revised"] as const;
export type ScenarioName = (typeof SCENARIOS)[number];
export type MerchantMode = "mock" | "sandbox" | "fallback_checkout";

export interface ScenarioOverrides {
  room_rent_discount_percent?: number;
  loading_percent?: number;
  loaded_member_token?: string;
}
export interface ScenarioState { scenario: ScenarioName; overrides: ScenarioOverrides }

/** Continuity-derived fields, copied from the approved ComparableTerms sent as `context`. */
export interface Continuity {
  member_tokens: string[];
  members: MemberTerms[];
  credits_carried: CreditType[];
  cumulative_bonus_paise: number;
}

export interface QuoteRequest {
  action: Action;
  product_id: string;
  sum_insured_paise: number;
  persona_id: string;
  period_start: string;
  continuity: Continuity;
}

export interface StoredQuote {
  quote_ref: string;
  request: QuoteRequest;
  final_terms: FinalTerms;
  scenario: ScenarioName;          // the scenario actually applied ("match" when not applicable)
  scenario_note: string | null;
}

export interface StoredProposal { proposal_id: string; quote_ref: string; request: QuoteRequest }

export interface Issuance {
  simulated_policy_ref: string;
  period_start: string;
  period_end: string;
  product_id: string;
  uin: string;
  sum_insured_paise: number;
  premium_paise: number;
}
export interface IssuanceRecord {
  quote_ref: string;
  payment_ref: string;
  terms_hash: string;
  issuance: Issuance;
  issued_at: string;
}
```

`src/errors.ts`:

```ts
export class SimError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export function errorBody(code: string, message: string, details: Record<string, unknown> = {}) {
  return { error: { code, message, details } };
}
```

`src/config.ts`:

```ts
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SCENARIOS, type MerchantMode, type ScenarioName } from "./types.js";

export interface PineEnv {
  clientId?: string;
  clientSecret?: string;
  merchantId?: string;
  grantexApiKey?: string;
  grantexAgentId?: string;
  grantexBaseUrl: string;
}

export interface SimConfig {
  host: string;
  port: number;
  publicBaseUrl: string;
  demoMode: boolean;
  merchantMode: MerchantMode;
  corpusSource: "min" | "verified";
  repoRoot: string;
  dataFile: string | null;
  defaultScenario: ScenarioName;
  mockSecret: string;
  pine: PineEnv;
  now: () => Date;
}

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const MODES: readonly string[] = ["mock", "sandbox", "fallback_checkout"];

export function loadConfig(env: NodeJS.ProcessEnv = process.env, overrides: Partial<SimConfig> = {}): SimConfig {
  const mode = env.PINE_MODE ?? "mock";
  if (!MODES.includes(mode)) throw new Error(`PINE_MODE must be mock|sandbox|fallback_checkout, got ${mode}`);
  const scenario = env.SIM_SCENARIO ?? "match";
  if (!(SCENARIOS as readonly string[]).includes(scenario)) throw new Error(`SIM_SCENARIO invalid: ${scenario}`);
  const corpus = env.SIM_CORPUS ?? "min";
  if (corpus !== "min" && corpus !== "verified") throw new Error(`SIM_CORPUS must be min|verified, got ${corpus}`);
  const dataEnv = env.INSURER_SIM_DATA_FILE;
  const port = Number(env.INSURER_SIM_PORT ?? 8200);
  const base: SimConfig = {
    host: "127.0.0.1",
    port,
    publicBaseUrl: env.INSURER_SIM_PUBLIC_URL ?? "http://localhost:8200",
    demoMode: env.DEMO_MODE === "1",
    merchantMode: mode as MerchantMode,
    corpusSource: corpus,
    repoRoot: REPO_ROOT,
    dataFile: dataEnv === undefined ? join(REPO_ROOT, "data", "insurer_sim.json")
      : dataEnv === "" || dataEnv === "memory" ? null : dataEnv,
    defaultScenario: scenario as ScenarioName,
    mockSecret: env.MOCK_MERCHANT_SECRET ?? "insurer-sim-mock-secret",
    pine: {
      clientId: env.PINE_CLIENT_ID || undefined,
      clientSecret: env.PINE_CLIENT_SECRET || undefined,
      merchantId: env.PINE_MERCHANT_ID || undefined,
      grantexApiKey: env.GRANTEX_API_KEY || undefined,
      grantexAgentId: env.GRANTEX_AGENT_ID || undefined,
      grantexBaseUrl: env.GRANTEX_BASE_URL ?? "https://api.grantex.dev",
    },
    now: () => new Date(),
  };
  return { ...base, ...overrides };
}
```

`config/fixture_overlays.json`:

```json
{
  "test-flagship": {
    "optional_covers": ["Room Rent Modification (fixture stand-in for Super Star PW p.31)"]
  }
}
```

`src/corpus.ts`:

```ts
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProductVersion, QuoteSnapshot } from "@coverageos/contracts";

export interface Corpus {
  source: "min" | "verified";
  products: Map<string, ProductVersion>;
  quotes: QuoteSnapshot[];
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function listJson(dir: string, recursive: boolean): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => {
      const p = join(dir, e.name);
      if (e.isDirectory()) return recursive ? listJson(p, true) : [];
      return e.name.endsWith(".json") ? [p] : [];
    })
    .sort();
}

type Overlay = Record<string, { optional_covers?: string[] }>;

function applyOverlay(p: ProductVersion, overlay: Overlay): ProductVersion {
  const o = overlay[p.product_id];
  if (!o?.optional_covers) return p;
  return {
    ...p,
    terms: {
      ...p.terms,
      optional_covers: { status: "known", value: o.optional_covers, evidence_ids: [], verified_by_human: false },
    },
  };
}

export function loadCorpus(opts: { repoRoot: string; source: "min" | "verified" }): Corpus {
  const { repoRoot, source } = opts;
  let productFiles: string[];
  let quoteFiles: string[];
  let overlay: Overlay = {};
  if (source === "min") {
    const dir = join(repoRoot, "fixtures", "corpus_min");
    productFiles = listJson(dir, false);
    quoteFiles = listJson(join(dir, "quotes"), true);
    const overlayPath = join(repoRoot, "services", "insurer-sim", "config", "fixture_overlays.json");
    if (existsSync(overlayPath)) overlay = readJson<Overlay>(overlayPath);
  } else {
    const dir = join(repoRoot, "corpus", "products");
    productFiles = listJson(dir, true).filter((f) => f.endsWith("terms.verified.json"));
    quoteFiles = listJson(join(repoRoot, "corpus", "quotes"), true);
  }
  const products = new Map<string, ProductVersion>();
  for (const f of productFiles) {
    const p = readJson<ProductVersion>(f);
    if (source === "verified" && p.tier_a_verified !== true) continue;
    products.set(p.product_id, applyOverlay(p, overlay));
  }
  if (products.size === 0) throw new Error(`corpus is empty (source=${source}, root=${repoRoot})`);
  const quotes = quoteFiles.map((f) => readJson<QuoteSnapshot>(f)).filter((q) => products.has(q.product_id));
  return { source, products, quotes };
}

export function findQuote(c: Corpus, productId: string, personaId: string, sumInsuredPaise: number): QuoteSnapshot | undefined {
  return c.quotes.find((q) => q.product_id === productId && q.persona_id === personaId && q.sum_insured_paise === sumInsuredPaise);
}

export function optionalCovers(p: ProductVersion): string[] {
  const f = p.terms.optional_covers;
  return f.status === "known" && Array.isArray(f.value) ? f.value : [];
}
```

`src/store.ts`:

```ts
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { IssuanceRecord, StoredProposal, StoredQuote } from "./types.js";

interface Snapshot {
  version: 1;
  quotes: Record<string, StoredQuote>;
  proposals: Record<string, StoredProposal>;
  issuances: Record<string, IssuanceRecord>;
}

export class SimStore {
  private quotes = new Map<string, StoredQuote>();
  private proposals = new Map<string, StoredProposal>();
  private issuances = new Map<string, IssuanceRecord>();

  constructor(private readonly file: string | null) {
    if (file && existsSync(file)) {
      const s = JSON.parse(readFileSync(file, "utf8")) as Snapshot;
      this.quotes = new Map(Object.entries(s.quotes));
      this.proposals = new Map(Object.entries(s.proposals));
      this.issuances = new Map(Object.entries(s.issuances));
    }
  }

  putQuote(q: StoredQuote): void { this.quotes.set(q.quote_ref, q); this.flush(); }
  getQuote(ref: string): StoredQuote | undefined { return this.quotes.get(ref); }
  putProposal(p: StoredProposal): void { this.proposals.set(p.proposal_id, p); this.flush(); }
  getProposal(id: string): StoredProposal | undefined { return this.proposals.get(id); }
  putIssuance(r: IssuanceRecord): void { this.issuances.set(r.quote_ref, r); this.flush(); }
  getIssuance(ref: string): IssuanceRecord | undefined { return this.issuances.get(ref); }

  private flush(): void {
    if (!this.file) return;
    const snap: Snapshot = {
      version: 1,
      quotes: Object.fromEntries(this.quotes),
      proposals: Object.fromEntries(this.proposals),
      issuances: Object.fromEntries(this.issuances),
    };
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(snap, null, 2));
    renameSync(tmp, this.file);
  }
}
```

`src/context.ts`:

```ts
import type { SimConfig } from "./config.js";
import { loadCorpus, type Corpus } from "./corpus.js";
import { SimStore } from "./store.js";
import type { ScenarioState } from "./types.js";

export interface SimContext {
  config: SimConfig;
  store: SimStore;
  corpus: Corpus;
  scenarioState: ScenarioState;
}

export function createContext(config: SimConfig): SimContext {
  return {
    config,
    store: new SimStore(config.dataFile),
    corpus: loadCorpus({ repoRoot: config.repoRoot, source: config.corpusSource }),
    scenarioState: { scenario: config.defaultScenario, overrides: {} },
  };
}
```

`src/routes/health.ts`:

```ts
import type { FastifyInstance } from "fastify";
import type { SimContext } from "../context.js";

export function registerHealth(app: FastifyInstance, ctx: SimContext): void {
  app.get("/health", async () => ({
    ok: true,
    scenario: ctx.scenarioState.scenario,
    merchant_mode: ctx.config.merchantMode,
    corpus: ctx.corpus.source,
    source_type: "simulated_insurer",
  }));
}
```

`src/server.ts` (replace):

```ts
import Fastify, { type FastifyInstance } from "fastify";
import { loadConfig, type SimConfig } from "./config.js";
import { createContext } from "./context.js";
import { SimError, errorBody } from "./errors.js";
import { registerHealth } from "./routes/health.js";

export function buildServer(overrides: Partial<SimConfig> = {}): FastifyInstance {
  const config = loadConfig(process.env, overrides);
  const ctx = createContext(config);
  const app = Fastify({ logger: false });

  // Every response, errors included, labels itself simulated.
  app.addHook("onRequest", async (_req, reply) => {
    reply.header("x-coverageos-source", "simulated_insurer");
  });

  // JSON parser that accepts an empty body (the P3P client POSTs the pay route without one).
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    if (body === "") return done(null, {});
    try {
      done(null, JSON.parse(body as string));
    } catch {
      done(new SimError(400, "INVALID_JSON", "request body is not valid JSON"), undefined);
    }
  });

  app.setNotFoundHandler((req, reply) =>
    reply.status(404).send(errorBody("NOT_FOUND", `route ${req.method} ${req.url.split("?")[0]} not found`)));
  app.setErrorHandler((err: Error, _req, reply) => {
    if (err instanceof SimError) return reply.status(err.status).send(errorBody(err.code, err.message, err.details));
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 400 && status < 500) return reply.status(status).send(errorBody("BAD_REQUEST", err.message));
    return reply.status(500).send(errorBody("INTERNAL", "internal error"));
  });

  registerHealth(app, ctx);
  // Routes added by later tasks are registered below, in order.

  return app;
}
```

`src/main.ts`:

```ts
import { loadConfig } from "./config.js";
import { buildServer } from "./server.js";

const config = loadConfig();
const app = buildServer();
await app.listen({ port: config.port, host: config.host });
console.log(
  `insurer-sim (simulated insurer) http://${config.host}:${config.port} ` +
  `scenario=${config.defaultScenario} merchant_mode=${config.merchantMode} corpus=${config.corpusSource}`,
);
```

- [ ] **Step 5: Run and expect pass**

Run: `cd services/insurer-sim && pnpm test && pnpm typecheck`
Expected: all tests PASS (health 2, corpus 5, store 2); `tsc` exits 0. If `tsc` reports the contracts package as unresolved, confirm `paths` in `tsconfig.json`; do not add `any`.

- [ ] **Step 6: Commit**

```bash
git add services/insurer-sim pnpm-lock.yaml
git commit -m "insurer-sim: skeleton, corpus loader with fixture overlay, persisted quote store"
```

---

### Task S10.2: TS port of the product-derived half of `assemble_comparable_terms`, validated against the S06 vectors

**Files:**
- Create: `src/terms.ts`, `test/terms.test.ts`
- Modify: `test/helpers.ts` (vector helpers)
- Create (only when S06.1 is not merged yet): `test/vectors/comparable_terms_vectors.copy.json`

**Interfaces:**
- Consumes: `Corpus`, `findQuote` (S10.1); `Continuity` (S10.1 `types.ts`); `SimError`; `termsHash` from `@coverageos/contracts`; `fixtures/comparable_terms_vectors.json` emitted by S06.1 (`cd services/core && uv run python -m app.gate.terms_vectors`): a JSON list of `{name, input, output, terms_hash}` where `input` is S06's `AssemblyInputs` (`action, insurer_id, product_id, uin, terms` = a complete `PolicyTerms`, `policy_type, sum_insured_paise, premium_paise, gst_included, continuity` = a `ContinuityReport`, `member_ages, cumulative_bonus_paise`) and `output` is the `ComparableTerms`.
- Produces:
  - `AssemblyInputs`: TS mirror of S06's model, used to read the vectors (the sim never receives one).
  - `ProductInputs` and `ProductDerived`: the fields the sim derives itself. `PRODUCT_KEYS` lists them: `insurer_id, product_id, uin, policy_type, sum_insured_paise, premium_paise, gst_included, room_rent, copays, deductible_paise, restoration, bonus, sublimits, period_start`.
  - `productDerivedTerms(i: ProductInputs) -> ProductDerived`: a port of ONLY the product-derived half of S06's `assemble_comparable_terms`.
  - `mergeTerms(action, product: ProductDerived, continuity: Continuity) -> ComparableTerms`: adds the continuity-derived half (`member_tokens`, `members[*]`, `credits_carried`, `cumulative_bonus_paise`), copied from the caller and sorted by the S06 rules.
  - `buildComparableTerms({action, product, quote, period_start, continuity}) -> ComparableTerms`: `productDerivedTerms` fed from the corpus and the quote, then `mergeTerms`.

**What is ported (S06 `assemble_comparable_terms`, product-derived half only):**
- `_known`: a fact whose `value` is null or missing raises `TERMS_NOT_VERIFIED`.
- `room_rent`: the one band with `si_min <= si` and (`si_max` null or `si < si_max`), wrapped with `proportionate_deduction`; none raises `TERMS_BAND_NOT_FOUND`.
- `copays`: keep a rule when `mandatory` or its trigger is not `optional_opted`; sort by `(trigger, threshold_age or -1, percent)`.
- `sublimits`: keep when (`si_min` null or `si_min <= si`) and (`si_max` null or `si < si_max`); sort by `(category, basis)`.
- `deductible_paise`: the minimum `amounts_paise` of the first option that is mandatory, has `kind != "none"` and has amounts; otherwise 0 (the quote's deductible is not used).
- `restoration`, `bonus`: the known values as they are. `insurer_id`, `product_id`, `uin` from the product; `policy_type`, `sum_insured_paise`, `premium_paise`, `gst_included` from the quote; `period_start` is the request's `period_start`.

Not ported (copied from `context` instead): effective co-pay per member, remaining waits, the bonus gating, `credits_carried`. The approved `ComparableTerms` the gate sends already holds them.

- [ ] **Step 1: Add the vector helpers to `test/helpers.ts`**

Append (add `existsSync` to the `node:fs` import; put the type imports at the top of the file):

```ts
import { existsSync } from "node:fs";
import type { ComparableTerms } from "@coverageos/contracts";
import type { AssemblyInputs } from "../src/terms.js";
import type { Continuity } from "../src/types.js";

export interface Vector { name: string; input: AssemblyInputs; output: ComparableTerms; terms_hash: string }

export const VECTORS_S06 = resolve(REPO, "fixtures/comparable_terms_vectors.json");
export const VECTORS_COPY = resolve(REPO, "services/insurer-sim/test/vectors/comparable_terms_vectors.copy.json");
const vectorPath = (): string => (existsSync(VECTORS_S06) ? VECTORS_S06 : VECTORS_COPY);

export const vectorsAvailable = (): boolean => existsSync(vectorPath());
export const loadVectors = (): Vector[] => JSON.parse(readFileSync(vectorPath(), "utf8")) as Vector[];
export function vector(name: string): Vector {
  const v = loadVectors().find((x) => x.name === name);
  if (!v) throw new Error(`vector ${name} not found in ${vectorPath()}`);
  return v;
}

/** The continuity-derived half of an approved ComparableTerms (what the sim copies from `context`). */
export function continuityOf(t: ComparableTerms): Continuity {
  return { member_tokens: t.member_tokens, members: t.members, credits_carried: t.credits_carried, cumulative_bonus_paise: t.cumulative_bonus_paise };
}

/** Household A hero (migrate to test-flagship at 10L). Its `output` is the approved ComparableTerms core sends as `context`. */
export const HERO = "migrate_flagship_10L_household_a";
export const heroTerms = (): ComparableTerms => vector(HERO).output;
export const heroContinuity = (): Continuity => continuityOf(heroTerms());
```

- [ ] **Step 2: Write the failing tests**

`test/terms.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { termsHash } from "@coverageos/contracts";
import { PRODUCT_KEYS, buildComparableTerms, mergeTerms, productDerivedTerms, type AssemblyInputs } from "../src/terms.js";
import { findQuote, loadCorpus } from "../src/corpus.js";
import { SimError } from "../src/errors.js";
import {
  HERO, REPO, VECTORS_COPY, VECTORS_S06, continuityOf, heroContinuity, heroTerms, loadVectors, vector, vectorsAvailable,
} from "./helpers.js";

const corpus = loadCorpus({ repoRoot: REPO, source: "min" });
const heroInput = (): AssemblyInputs => structuredClone(vector(HERO).input);
const code = (fn: () => unknown): string | undefined => {
  try { fn(); } catch (e) { return (e as SimError).code; }
  return undefined;
};
const vectors = vectorsAvailable() ? loadVectors() : [];

describe("S06 vectors", () => {
  it("a vector file is present (fixtures/comparable_terms_vectors.json or the checked-in copy)", () => {
    expect(vectorsAvailable(), "see Task S10.2 step 6").toBe(true);
    expect(vectors.length).toBeGreaterThanOrEqual(6);
  });

  it.each(vectors.map((v) => [v.name, v] as const))("S06 vectors: %s product half, merge and terms_hash match", (_name, v) => {
    // product-derived half rebuilt from the vector's product terms and quote fields
    const product = productDerivedTerms({ ...v.input, period_start: v.output.period_start });
    expect(Object.keys(product).sort()).toEqual([...PRODUCT_KEYS].sort());
    for (const k of PRODUCT_KEYS) expect(product[k], k).toEqual(v.output[k]);
    // continuity-derived half taken from the vector's output, merged
    const merged = mergeTerms(v.input.action, product, continuityOf(v.output));
    expect(merged).toEqual(v.output);
    expect(termsHash(merged)).toBe(v.terms_hash);
  });

  it.skipIf(!(existsSync(VECTORS_S06) && existsSync(VECTORS_COPY)))(
    "S06 vector file and the checked-in copy have not diverged", () => {
      const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
      expect(read(VECTORS_COPY), "refresh the copy from fixtures/comparable_terms_vectors.json or delete it").toEqual(read(VECTORS_S06));
    });
});

describe("product-derived half", () => {
  it("is order-insensitive: the shuffled vector gives the same product half as the sorted one", () => {
    const half = (name: string) => {
      const v = vector(name);
      return productDerivedTerms({ ...v.input, period_start: v.output.period_start });
    };
    expect(half("mixed_rules_shuffled_inputs_same_hash")).toEqual(half("mixed_rules_sorted_and_filtered"));
  });

  it("refuses a product fact that is not known", () => {
    const i = { ...heroInput(), period_start: "2026-11-01" };
    i.terms.restoration = { status: "unknown" };
    expect(code(() => productDerivedTerms(i))).toBe("TERMS_NOT_VERIFIED");
  });

  it("refuses a sum insured no room-rent band covers", () => {
    const i = { ...heroInput(), period_start: "2026-11-01" };
    i.terms.room_rent = { ...i.terms.room_rent, value: { bands: [{ si_min_paise: 0, si_max_paise: 10, kind: "any_room" }], proportionate_deduction: false } };
    expect(code(() => productDerivedTerms(i))).toBe("TERMS_BAND_NOT_FOUND");
  });

  it("uses the smallest amount of a mandatory deductible option and ignores optional ones", () => {
    const i = { ...heroInput(), period_start: "2026-11-01" };
    const opts = (o: object[]) => ({ ...i.terms.deductible_options, value: o as never });
    i.terms.deductible_options = opts([{ kind: "aggregate", amounts_paise: [2_500_000, 1_000_000], mandatory: true }]);
    expect(productDerivedTerms(i).deductible_paise).toBe(1_000_000);
    i.terms.deductible_options = opts([{ kind: "aggregate", amounts_paise: [1_000_000], mandatory: false }]);
    expect(productDerivedTerms(i).deductible_paise).toBe(0);
  });
});

describe("buildComparableTerms (corpus + quote + caller continuity)", () => {
  it("reproduces the hero vector byte for byte (match hash)", () => {
    const built = buildComparableTerms({
      action: "migrate", product: corpus.products.get("test-flagship")!,
      quote: findQuote(corpus, "test-flagship", "persona_a", 100_000_000)!,
      period_start: heroTerms().period_start, continuity: heroContinuity(),
    });
    expect(built).toEqual(vector(HERO).output);
    expect(termsHash(built)).toBe(vector(HERO).terms_hash);
  });

  it("takes product-derived fields from the corpus and the quote, and continuity fields from the caller", () => {
    const cont = { ...heroContinuity(), cumulative_bonus_paise: 777 };
    const t = buildComparableTerms({
      action: "renew", product: corpus.products.get("test-legacy")!,
      quote: findQuote(corpus, "test-legacy", "persona_a", 50_000_000)!, period_start: "2026-11-01", continuity: cont,
    });
    expect([t.premium_paise, t.product_id, t.sum_insured_paise, t.cumulative_bonus_paise]).toEqual([3_650_000, "test-legacy", 50_000_000, 777]);
    expect(t.members).toEqual(cont.members);
    expect(t.room_rent.bands).toHaveLength(1);
  });
});
```

- [ ] **Step 3: Run and expect failure**

Run: `cd services/insurer-sim && pnpm test terms`
Expected: FAIL with `Cannot find module '../src/terms.js'` (the vector guard test also fails until step 6).

- [ ] **Step 4: Implement `src/terms.ts`**

```ts
import type {
  Action, BonusRule, ComparableTerms, ContinuityReport, CopayRule, DeductibleOption, PolicyTerms,
  ProductVersion, QuoteSnapshot, RestorationRule, RoomRentBand, RoomRentRule, Sublimit,
} from "@coverageos/contracts";
import { SimError } from "./errors.js";
import type { Continuity } from "./types.js";

/** TS mirror of S06's AssemblyInputs: the `input` of fixtures/comparable_terms_vectors.json. The sim never receives one. */
export interface AssemblyInputs {
  action: Action;
  insurer_id: string;
  product_id: string;
  uin: string;
  terms: PolicyTerms;
  policy_type: ComparableTerms["policy_type"];
  sum_insured_paise: number;
  premium_paise: number;
  gst_included: boolean;
  continuity: ContinuityReport;
  member_ages: Record<string, { age: number; entry_age: number }>;
  cumulative_bonus_paise: number;
}

/** What the sim rebuilds on its own from the corpus and the quote. */
export interface ProductInputs {
  insurer_id: string;
  product_id: string;
  uin: string;
  terms: PolicyTerms;
  policy_type: ComparableTerms["policy_type"];
  sum_insured_paise: number;
  premium_paise: number;
  gst_included: boolean;
  period_start: string;
}

export const PRODUCT_KEYS = [
  "insurer_id", "product_id", "uin", "policy_type", "sum_insured_paise", "premium_paise", "gst_included",
  "room_rent", "copays", "deductible_paise", "restoration", "bonus", "sublimits", "period_start",
] as const;
export type ProductDerived = Pick<ComparableTerms, (typeof PRODUCT_KEYS)[number]>;

const cmp = <T extends string | number>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);

function known<T>(terms: PolicyTerms, name: keyof PolicyTerms): T {
  const fact = terms[name] as { value?: unknown } | undefined;
  if (!fact || fact.value === undefined || fact.value === null) {
    throw new SimError(422, "TERMS_NOT_VERIFIED", `${String(name)} is not a known value for this product`, { field: name });
  }
  return fact.value as T;
}

function roomRentAt(rule: RoomRentRule, si: number): RoomRentRule {
  const band = rule.bands.find((b: RoomRentBand) => b.si_min_paise <= si && (b.si_max_paise === null || b.si_max_paise === undefined || si < b.si_max_paise));
  if (!band) throw new SimError(422, "TERMS_BAND_NOT_FOUND", `no room-rent band covers sum insured ${si}`, { si });
  return { bands: [{ ...band }], proportionate_deduction: rule.proportionate_deduction };
}

/** Mandatory rules plus conditional ones (hashed too, so adding one is detected); optional, un-opted rules are dropped. */
function keptCopays(rules: CopayRule[]): CopayRule[] {
  return rules
    .filter((r) => r.mandatory || r.trigger !== "optional_opted")
    .map((r) => ({ ...r }))
    .sort((a, b) => cmp(a.trigger, b.trigger) || cmp(a.threshold_age ?? -1, b.threshold_age ?? -1) || cmp(a.percent, b.percent));
}

function sublimitsAt(items: Sublimit[], si: number): Sublimit[] {
  return items
    .filter((s) => (s.si_min_paise == null || s.si_min_paise <= si) && (s.si_max_paise == null || si < s.si_max_paise))
    .map((s) => ({ ...s }))
    .sort((a, b) => cmp(a.category, b.category) || cmp(a.basis, b.basis));
}

function deductible(terms: PolicyTerms): number {
  for (const opt of known<DeductibleOption[]>(terms, "deductible_options")) {
    if (opt.mandatory && opt.kind !== "none" && opt.amounts_paise.length > 0) return Math.min(...opt.amounts_paise);
  }
  return 0;
}

export function productDerivedTerms(i: ProductInputs): ProductDerived {
  const si = i.sum_insured_paise;
  return {
    insurer_id: i.insurer_id,
    product_id: i.product_id,
    uin: i.uin,
    policy_type: i.policy_type,
    sum_insured_paise: si,
    premium_paise: i.premium_paise,
    gst_included: i.gst_included,
    room_rent: roomRentAt(known<RoomRentRule>(i.terms, "room_rent"), si),
    copays: keptCopays(known<CopayRule[]>(i.terms, "copays")),
    deductible_paise: deductible(i.terms),
    restoration: { ...known<RestorationRule>(i.terms, "restoration") },
    bonus: { ...known<BonusRule>(i.terms, "bonus") },
    sublimits: sublimitsAt(known<Sublimit[]>(i.terms, "sublimits"), si),
    period_start: i.period_start,
  };
}

/** Adds the continuity-derived half (copied from the caller's context), sorted by the S06 rules. */
export function mergeTerms(action: Action, product: ProductDerived, c: Continuity): ComparableTerms {
  return {
    action,
    ...product,
    member_tokens: [...c.member_tokens].sort(cmp),
    cumulative_bonus_paise: c.cumulative_bonus_paise,
    members: c.members.map((m) => ({ ...m })).sort((a, b) => cmp(a.member_token, b.member_token)),
    credits_carried: [...c.credits_carried].sort(cmp),
  };
}

export interface BuildInput {
  action: Action;
  product: ProductVersion;
  quote: QuoteSnapshot;
  period_start: string;
  continuity: Continuity;
}

export function buildComparableTerms(i: BuildInput): ComparableTerms {
  const product = productDerivedTerms({
    insurer_id: i.product.insurer_id,
    product_id: i.product.product_id,
    uin: i.product.uin,
    terms: i.product.terms,
    policy_type: i.quote.policy_type,
    sum_insured_paise: i.quote.sum_insured_paise,
    premium_paise: i.quote.premium_paise,
    gst_included: i.quote.gst_included,
    period_start: i.period_start,
  });
  return mergeTerms(i.action, product, i.continuity);
}
```

- [ ] **Step 5: Type-check**

Run: `pnpm typecheck`. Expected: exit 0. Fix mismatches against `packages/contracts/src/types.ts` by narrowing, not by `any`.

- [ ] **Step 6: Get the vectors in place, then run**

`fixtures/comparable_terms_vectors.json` is S06.1's output; S10.2 cannot be validated without it (the interfaces sheet schedules S06.1 first for that reason). The sim's own builder never authors the vectors.

1. Check whether S06.1 has merged: `git fetch origin && git ls-tree origin/master fixtures/comparable_terms_vectors.json`.
2. **Merged:** merge or rebase onto `master`. The tests read the fixture directly; no copy is checked in.
3. **Not merged, but the S06 branch has it:** `mkdir -p services/insurer-sim/test/vectors && git show <s06-branch>:fixtures/comparable_terms_vectors.json > services/insurer-sim/test/vectors/comparable_terms_vectors.copy.json`. If the branch has only the generator, run it there (`cd services/core && uv run python -m app.gate.terms_vectors`) and copy the result the same way.
4. **Not produced anywhere:** stop and raise it; do not fabricate vectors.
5. When the copy exists and the S06 file later lands, the "have not diverged" test fails if they differ. Delete the copy once `master` carries the fixture.
6. Run `cd services/insurer-sim && pnpm test terms`. Expected: all PASS (guard, one test per vector, 4 product-half tests, 2 build tests, divergence test when both files exist). A failing vector is a port divergence: fix `src/terms.ts` against S06's `assemble_comparable_terms`, never the vector.

- [ ] **Step 7: Commit**

```bash
git add services/insurer-sim
git commit -m "insurer-sim: TS port of the product-derived half of the ComparableTerms builder, checked against the S06 vectors"
```

---

### Task S10.3a: Scenario engine (pure)

**Files:**
- Create: `src/scenarios.ts`, `test/scenarios.test.ts`

**Interfaces:**
- Consumes: `ComparableTerms`, `ProductVersion`, `optionalCovers` (S10.1), `buildComparableTerms` (S10.2), `heroContinuity` (test helper), `ScenarioName`, `ScenarioOverrides`.
- Produces: `applyScenario({scenario, action, terms, product, overrides}) -> {terms, underwriting_note, applied, requested, note}`; `scaleBp`. `applied` is `"match"` whenever the scenario did not apply.

- [ ] **Step 1: Write the failing tests**

`test/scenarios.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import type { Action, ComparableTerms, ProductVersion } from "@coverageos/contracts";
import { applyScenario, scaleBp } from "../src/scenarios.js";
import { buildComparableTerms } from "../src/terms.js";
import { findQuote, loadCorpus } from "../src/corpus.js";
import type { ScenarioName, ScenarioOverrides } from "../src/types.js";
import { REPO, heroContinuity, leafDiff } from "./helpers.js";

const corpus = loadCorpus({ repoRoot: REPO, source: "min" });
const flagship = corpus.products.get("test-flagship")!;
const legacy = corpus.products.get("test-legacy")!;
const termsFor = (p: ProductVersion, si: number, action: Action): ComparableTerms =>
  buildComparableTerms({ action, product: p, quote: findQuote(corpus, p.product_id, "persona_a", si)!, period_start: "2026-11-01", continuity: heroContinuity() });
const base = termsFor(flagship, 100_000_000, "migrate");
const run = (scenario: ScenarioName, action: Action, o: { product?: ProductVersion; terms?: ComparableTerms; overrides?: ScenarioOverrides } = {}) =>
  applyScenario({ scenario, action, terms: o.terms ?? base, product: o.product ?? flagship, overrides: o.overrides ?? {} });

describe("scaleBp", () => {
  it("rounds half up in integer arithmetic", () => {
    expect(scaleBp(5_200_000, 9_500)).toBe(4_940_000);
    expect(scaleBp(5_200_000, 11_800)).toBe(6_136_000);
    expect(scaleBp(101, 11_800)).toBe(119);
    expect(scaleBp(5, 5_000)).toBe(3);
  });
});

describe("applyScenario", () => {
  it("match is the identity and does not mutate its input", () => {
    const before = structuredClone(base);
    const r = run("match", "migrate");
    expect(r.terms).toEqual(base);
    expect(r.underwriting_note).toBeNull();
    expect(r.applied).toBe("match");
    expect(base).toEqual(before);
  });

  it("each mutation changes exactly the documented fields against match", () => {
    const rr = run("room_rent_modified", "migrate");
    expect(leafDiff(base, rr.terms)).toEqual(["premium_paise", "room_rent.bands[0].kind"]);
    expect(rr.terms.premium_paise).toBe(4_940_000);
    expect(rr.terms.room_rent.bands[0].kind).toBe("single_private_ac");
    expect(rr.underwriting_note).toBeNull();
    expect(rr.applied).toBe("room_rent_modified");
    expect(rr.note).toMatch(/illustrative/);

    const port = termsFor(flagship, 100_000_000, "port");
    const pl = run("port_underwriting_loading", "port", { terms: port });
    expect(leafDiff(port, pl.terms)).toEqual(["premium_paise"]);
    expect(pl.terms.premium_paise).toBe(6_136_000);
    expect(pl.underwriting_note!.startsWith("Accepted with 18% loading for MEMBER_02 (declared condition)")).toBe(true);
    expect(pl.note).toMatch(/illustrative/i);

    const vr = run("version_revised", "migrate");
    expect(leafDiff(base, vr.terms)).toEqual(["uin"]);
    expect(vr.terms.uin).toBe("TSTHLIP00002V022526");
    expect(vr.underwriting_note).toBeNull();
  });

  it("room_rent_modified takes the discount from cover evidence, then from an operator override", () => {
    const p = structuredClone(flagship);
    p.terms.optional_covers = { status: "known", value: ["Room Rent Modification: 7.5% discount"], evidence_ids: ["ev_X"], verified_by_human: true };
    const ev = run("room_rent_modified", "migrate", { product: p });
    expect(ev.terms.premium_paise).toBe(4_810_000);
    expect(ev.note).toMatch(/verified optional-cover evidence/);
    const ov = run("room_rent_modified", "migrate", { overrides: { room_rent_discount_percent: 10 } });
    expect(ov.terms.premium_paise).toBe(4_680_000);
    expect(ov.note).toMatch(/operator override/);
  });

  it.each([
    ["room_rent_modified on a renew", "room_rent_modified", "renew"],
    ["room_rent_modified on an si_change", "room_rent_modified", "si_change"],
    ["port_underwriting_loading on a migrate", "port_underwriting_loading", "migrate"],
    ["port_underwriting_loading on a renew", "port_underwriting_loading", "renew"],
  ] as const)("%s is not applicable: match terms plus a scenario_not_applicable note", (_n, scenario, action) => {
    const terms = termsFor(flagship, 100_000_000, action);
    const r = run(scenario, action, { terms });
    expect(r.terms).toEqual(terms);
    expect(r.applied).toBe("match");
    expect(r.requested).toBe(scenario);
    expect(r.underwriting_note!.startsWith(`scenario_not_applicable: ${scenario}`)).toBe(true);
  });

  it("room_rent_modified is not applicable without the optional cover or when already single private AC", () => {
    const t5 = termsFor(legacy, 50_000_000, "migrate");
    expect(run("room_rent_modified", "migrate", { product: legacy, terms: t5 }).applied).toBe("match");
    const t10 = termsFor(legacy, 100_000_000, "migrate");
    const p = structuredClone(legacy);
    p.terms.optional_covers = { status: "known", value: ["Room Rent Modification"], evidence_ids: [], verified_by_human: false };
    const r = run("room_rent_modified", "migrate", { product: p, terms: t10 });
    expect(r.applied).toBe("match");
    expect(r.underwriting_note).toMatch(/already single private AC/);
  });

  it("port loading needs the loaded member on the policy; the operator can pick another", () => {
    const port = termsFor(flagship, 100_000_000, "port");
    const solo = { ...port, member_tokens: ["MEMBER_01"] };
    expect(run("port_underwriting_loading", "port", { terms: solo }).applied).toBe("match");
    const pick = run("port_underwriting_loading", "port", { terms: port, overrides: { loaded_member_token: "MEMBER_03", loading_percent: 25 } });
    expect(pick.terms.premium_paise).toBe(6_500_000);
    expect(pick.underwriting_note).toMatch(/25% loading for MEMBER_03/);
  });

  it("version_revised applies to any action and is not applicable to an unparsable UIN", () => {
    expect(run("version_revised", "renew", { terms: termsFor(flagship, 100_000_000, "renew") }).terms.uin).toBe("TSTHLIP00002V022526");
    const weird = { ...base, uin: "NOVERSION" };
    expect(run("version_revised", "migrate", { terms: weird }).applied).toBe("match");
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `cd services/insurer-sim && pnpm test scenarios`
Expected: FAIL with `Cannot find module '../src/scenarios.js'`.

- [ ] **Step 3: Implement `src/scenarios.ts`**

```ts
import type { Action, ComparableTerms, ProductVersion } from "@coverageos/contracts";
import { optionalCovers } from "./corpus.js";
import type { ScenarioName, ScenarioOverrides } from "./types.js";

export const DEFAULT_DISCOUNT_BP = 500; // 5%, illustrative
export const DEFAULT_LOADING_PCT = 18;  // illustrative
export const DEFAULT_LOADED_MEMBER = "MEMBER_02";
const ROOM_RENT_COVER = /room rent modification/i;

/** premium x (bp / 10000), rounded half up, integer arithmetic. */
export const scaleBp = (paise: number, bp: number): number => Math.floor((paise * bp + 5000) / 10000);
const pctToBp = (pct: number): number => Math.round(pct * 100);

export interface ScenarioInput {
  scenario: ScenarioName;
  action: Action;
  terms: ComparableTerms;
  product: ProductVersion;
  overrides: ScenarioOverrides;
}
export interface ScenarioResult {
  terms: ComparableTerms;
  underwriting_note: string | null;
  applied: ScenarioName;
  requested: ScenarioName;
  note: string | null;
}

function notApplicable(i: ScenarioInput, reason: string): ScenarioResult {
  return {
    terms: i.terms,
    underwriting_note: `scenario_not_applicable: ${i.scenario} ${reason}`,
    applied: "match",
    requested: i.scenario,
    note: `${i.scenario} not applicable: ${reason}`,
  };
}

function applied(i: ScenarioInput, terms: ComparableTerms, underwriting: string | null, note: string | null): ScenarioResult {
  return { terms, underwriting_note: underwriting, applied: i.scenario, requested: i.scenario, note };
}

function roomRentModified(i: ScenarioInput): ScenarioResult {
  if (i.action !== "migrate" && i.action !== "port") return notApplicable(i, `applies only to migrate or port, got ${i.action}`);
  const cover = optionalCovers(i.product).find((c) => ROOM_RENT_COVER.test(c));
  if (!cover) return notApplicable(i, "target product has no Room Rent Modification optional cover");
  const band = i.terms.room_rent.bands[0];
  if (band.kind === "single_private_ac") return notApplicable(i, "room rent is already single private AC");

  const evidencePct = /(\d+(?:\.\d+)?)\s*%/.exec(cover)?.[1];
  const o = i.overrides.room_rent_discount_percent;
  const [bp, source] = o !== undefined ? [pctToBp(o), "operator override"]
    : evidencePct !== undefined ? [pctToBp(Number(evidencePct)), "from verified optional-cover evidence"]
    : [DEFAULT_DISCOUNT_BP, "illustrative default (no verified discount evidence)"];

  const terms = structuredClone(i.terms);
  terms.room_rent.bands = [{ ...band, kind: "single_private_ac", per_day_limit_paise: null, percent_of_si: null, icu_percent_of_si: null }];
  terms.premium_paise = scaleBp(i.terms.premium_paise, 10000 - bp);
  return applied(i, terms, null, `room_rent_modified: ${bp / 100}% discount ${source}`);
}

function portLoading(i: ScenarioInput): ScenarioResult {
  if (i.action !== "port") return notApplicable(i, `applies only to port, got ${i.action}`);
  const member = i.overrides.loaded_member_token ?? DEFAULT_LOADED_MEMBER;
  if (!i.terms.member_tokens.includes(member)) return notApplicable(i, `${member} is not on the policy`);
  const pct = i.overrides.loading_percent ?? DEFAULT_LOADING_PCT;
  const terms = structuredClone(i.terms);
  terms.premium_paise = scaleBp(i.terms.premium_paise, 10000 + pctToBp(pct));
  return applied(
    i, terms,
    `Accepted with ${pct}% loading for ${member} (declared condition). Illustrative loading, not an insurer decision.`,
    `port_underwriting_loading: ${pct}% loading is illustrative`,
  );
}

function versionRevised(i: ScenarioInput): ScenarioResult {
  const m = /^(.+V)(\d{2})(\d{4})$/.exec(i.terms.uin);
  if (!m) return notApplicable(i, `UIN ${i.terms.uin} has no version segment`);
  const next = Number(m[2]) + 1;
  if (next > 99) return notApplicable(i, "UIN version cannot be incremented");
  const terms = structuredClone(i.terms);
  terms.uin = `${m[1]}${String(next).padStart(2, "0")}${m[3]}`;
  return applied(i, terms, null, `version_revised: UIN ${i.terms.uin} -> ${terms.uin}`);
}

export function applyScenario(i: ScenarioInput): ScenarioResult {
  switch (i.scenario) {
    case "match": return { terms: i.terms, underwriting_note: null, applied: "match", requested: "match", note: null };
    case "room_rent_modified": return roomRentModified(i);
    case "port_underwriting_loading": return portLoading(i);
    case "version_revised": return versionRevised(i);
  }
}
```

- [ ] **Step 4: Run and expect pass**

Run: `cd services/insurer-sim && pnpm test scenarios && pnpm typecheck`
Expected: all PASS, `tsc` exit 0.

- [ ] **Step 5: Write `docs/demo/scenarios.md`**

```bash
mkdir -p docs/demo
```

Create `docs/demo/scenarios.md`:

````markdown
# Insurer-sim demo scenarios

Everything here is produced by the **Simulated insurer (for demo)**. No Indian insurer exposes a renewal, proposal or bind API, so the sim plays that side. Final terms are always derived from verified corpus terms and captured quotes, then one documented mutation is applied. The approved and final terms differ only by that mutation. Numbers marked *illustrative* are not from any filing or quote.

Operator control (only when `DEMO_MODE=1`, otherwise 404):

```bash
curl -s -X PUT localhost:8200/v1/_scenario -H 'content-type: application/json' \
  -d '{"scenario":"room_rent_modified"}'
```

The scenario in force when `GET /v1/proposals/:id/final-terms` is called is the one applied. Create the proposal first, flip the scenario, then run the gate's final recheck.

If a scenario does not apply to the action, the sim returns the `match` terms and sets `underwriting_note` to `scenario_not_applicable: <scenario> <reason>` (headers `X-Sim-Scenario: match`, `X-Sim-Scenario-Requested: <scenario>`). It never fakes a mutation.

| Scenario | Applies when | Mutation | Gate outcome |
|---|---|---|---|
| `match` | always | none | pay |
| `room_rent_modified` (hero) | action is migrate or port, target has an optional Room Rent Modification cover, band is not already single private AC | `room_rent` band becomes `single_private_ac`; premium lowered by the discount | pause, diff shown, re-approval asked. Premium is under the cap, so Pine alone would pay. |
| `port_underwriting_loading` | action is port and the loaded member is on the policy | premium x 1.18; `underwriting_note` set | pause (premium above approval), re-approval needs a new consent |
| `version_revised` | any action with a UIN ending `V<nn><yyyy>` | UIN version + 1 (V02 to V03); nothing else | informational note, pay |

## `room_rent_modified`

- **Real basis:** Star Health Super Star offers an optional Room Rent Modification that steps the room entitlement from Any Room down to single private A/C, shared room or general ward in exchange for a premium discount. Channels apply such options at proposal stage, so a final proposal can differ from the quoted one.
- **Citation:** Star Super Star Policy Wording (UIN SHAHLIP27049V022627) p.10 (room rent, Any Room) and p.31 (optional cover: Room Rent Modification). Summary row in `docs/research/2026-09-17-corpus-shortlist.md`.
- **Illustrative:** the discount. If the verified optional-cover text carries a percentage the sim uses it. Otherwise it defaults to 5% and says so in `X-Sim-Scenario-Note`. `overrides.room_rent_discount_percent` sets it explicitly.
- **Fixture note:** until S02 supplies verified terms the sim reads `fixtures/corpus_min`, whose products list no optional covers. `services/insurer-sim/config/fixture_overlays.json` adds the cover to `test-flagship` only. The overlay does not touch any field that enters ComparableTerms.

## `port_underwriting_loading`

- **Real basis:** a port is subject to the acquiring insurer's underwriting under its Board-approved policy, so acceptance can come with a premium loading for a declared condition.
- **Citation:** IRDAI (Insurance Products) Regulations 2024, Schedule III, para 10.2 (`docs/research/2026-09-17-external-facts.md` §3).
- **Illustrative:** the 18% loading and the choice of `MEMBER_02` (the household A member with a declared condition). Both can be overridden with `overrides.loading_percent` and `overrides.loaded_member_token`.
- **Note text:** `Accepted with 18% loading for MEMBER_02 (declared condition). Illustrative loading, not an insurer decision.`

## `version_revised`

- **Real basis:** insurers file revised versions of a product with the regulator, and the version is the `V<nn>` segment of the UIN. The corpus already shows different live versions (`V09` on Star Family Health Optima, `V10` on HDFC ERGO Optima Restore).
- **Citation:** UINs in `docs/research/2026-09-17-corpus-shortlist.md` (Family Health Optima `SHAHLIP26046V092526`, Optima Restore `HDFHLIP26055V102526`).
- **Mutation:** the same UIN prefix, version incremented by one. Terms are identical, so the terms hash still changes (the UIN is inside ComparableTerms) and the gate should show an informational, not material, difference.

## Cut from R1

`bonus_reduced_after_claim` needed household B on a Care base policy, which is no longer in the core corpus. It comes back with the expansion corpus.
````

- [ ] **Step 6: Commit**

```bash
git add services/insurer-sim docs/demo/scenarios.md
git commit -m "insurer-sim: scenario engine with not-applicable rule; document scenarios and their real basis"
```

---

### Task S10.3b: Quote routes, scenario control and request validation

**Files:**
- Create: `src/validate.ts`, `src/quotes.ts`, `src/routes/quotes.ts`, `src/routes/scenario.ts`, `test/quotes.test.ts`, `test/scenario-route.test.ts`
- Modify: `src/server.ts` (register routes)

**Interfaces:**
- Consumes: `buildComparableTerms` (S10.2), `applyScenario` (S10.3a), `SimContext`, `SimStore`, `termsHash`.
- Produces: `parseQuoteRequest(body, "renewal"|"proposal") -> QuoteRequest`; `QuoteService` (`build(req, quote_ref, persist) -> StoredQuote`, `finalTermsForProposal(id) -> StoredQuote`); routes below.

**Request bodies are those of S10 spec section 2.** `context` is the approved `ComparableTerms` the gate holds. The sim copies `member_tokens`, `members`, `credits_carried` and `cumulative_bonus_paise` from it and ignores the rest, so a request may carry the full object (as S06's client sends it) or, as below, only the fields the sim reads. Hash values in the examples are illustrative; the tests assert against the S06 vector.

`POST /v1/proposals`

```json
{ "action": "migrate", "product_id": "test-flagship", "sum_insured_paise": 100000000,
  "member_tokens": ["MEMBER_01", "MEMBER_02", "MEMBER_03"], "persona_id": "persona_a", "period_start": "2026-11-01",
  "context": {
    "member_tokens": ["MEMBER_01", "MEMBER_02", "MEMBER_03"],
    "members": [
      { "member_token": "MEMBER_01", "copay_percent_effective": 0, "ped_waiting_remaining_months": 0, "specific_waiting_remaining_months": 24 },
      { "member_token": "MEMBER_02", "copay_percent_effective": 0, "ped_waiting_remaining_months": 36, "specific_waiting_remaining_months": 24 },
      { "member_token": "MEMBER_03", "copay_percent_effective": 0, "ped_waiting_remaining_months": 0, "specific_waiting_remaining_months": 24 } ],
    "credits_carried": ["bonus", "initial_waiting", "moratorium", "ped_waiting", "specific_waiting", "sum_insured"],
    "cumulative_bonus_paise": 30000000 } }
```

Response 200: `{"proposal_id":"prop_3F9A1C0D22B7","source_type":"simulated_insurer"}`.

`GET /v1/proposals/prop_3F9A1C0D22B7/final-terms` response 200 (`terms` abbreviated here to its changing fields; the body carries the full ComparableTerms as in `fixtures/api/ComparableTerms.json`), headers `X-Sim-Scenario: match`, `X-Sim-Scenario-Requested: match`:

```json
{ "quote_ref": "qr_3F9A1C0D22B7", "terms": { "action": "migrate", "premium_paise": 5200000, "uin": "TSTHLIP00002V012526" },
  "terms_hash": "sha256:292c74113cd66156e4b03b5edb139d3be21788eb4ce0bd4916cde6183e3ec894",
  "underwriting_note": null, "pay_url": "http://localhost:8200/v1/quotes/qr_3F9A1C0D22B7/pay",
  "source_type": "simulated_insurer", "fetched_at": "2026-09-25T10:00:00.000Z" }
```

After `PUT /v1/_scenario {"scenario":"room_rent_modified"}` the same GET returns the same `quote_ref`, `premium_paise: 4940000`, `room_rent.bands[0].kind: "single_private_ac"`, a different `terms_hash`, header `X-Sim-Scenario: room_rent_modified`.

`POST /v1/renewal-quotes`: body as above with `"policy_token": "POLICY_01"` in place of `"action"`; response 200 is the `FinalTerms` directly (`action` is `renew`), stored under a new `quote_ref`. Under `port_underwriting_loading` with an eligible port proposal the `underwriting_note` is `Accepted with 18% loading for MEMBER_02 (declared condition). Illustrative loading, not an insurer decision.`

`PUT /v1/_scenario` body `{"scenario":"port_underwriting_loading","overrides":{"loading_percent":25}}`, response 200 `{"scenario":"port_underwriting_loading","overrides":{"loading_percent":25},"source_type":"simulated_insurer"}`. `GET /v1/_scenario` returns the same shape. Without `DEMO_MODE=1` both return 404 `{"error":{"code":"NOT_FOUND",...}}`.

Errors: 422 `VALIDATION_ERROR` (`details.field`), 422 `NOT_A_TOKEN` (a value that is not `MEMBER_NN`/`POLICY_NN`), 404 `PRODUCT_NOT_FOUND`, 404 `QUOTE_NOT_FOUND`, 404 `PROPOSAL_NOT_FOUND`.

- [ ] **Step 1: Write the failing tests**

`test/quotes.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type { ComparableTerms, FinalTerms } from "@coverageos/contracts";
import { FIXED_NOW, HERO, heroContinuity, heroTerms, testServer, proposalBody, renewalBody, vector } from "./helpers.js";

const post = (app: FastifyInstance, url: string, payload: unknown) => app.inject({ method: "POST", url, payload: payload as object });
const put = (app: FastifyInstance, scenario: string, overrides?: object) =>
  app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario, ...(overrides ? { overrides } : {}) } });
async function finalTerms(app: FastifyInstance, body = proposalBody()) {
  const p = await post(app, "/v1/proposals", body);
  expect(p.statusCode).toBe(200);
  const id = p.json().proposal_id as string;
  const r = await app.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` });
  return { id, res: r, ft: r.json() as FinalTerms };
}

describe("quote routes", () => {
  it("match: proposal final-terms hash equals the shared vector hash", async () => {
    const app = testServer();
    const p = await post(app, "/v1/proposals", proposalBody());
    expect(p.json()).toMatchObject({ source_type: "simulated_insurer" });
    expect(p.json().proposal_id).toMatch(/^prop_[0-9A-F]{12}$/);
    const { ft, res } = await finalTerms(app);
    expect(ft.terms_hash).toBe(vector(HERO).terms_hash);
    expect(ft.terms).toEqual(vector(HERO).output);
    expect(ft.quote_ref).toMatch(/^qr_[0-9A-F]{12}$/);
    expect(ft.pay_url).toBe(`http://localhost:8200/v1/quotes/${ft.quote_ref}/pay`);
    expect(ft.source_type).toBe("simulated_insurer");
    expect(ft.underwriting_note).toBeNull();
    expect(ft.fetched_at).toBe(FIXED_NOW.toISOString());
    expect(res.headers["x-sim-scenario"]).toBe("match");
  });

  it("never echoes product-derived fields from context", async () => {
    const app = testServer();
    // context is the approved ComparableTerms: tamper with every product-derived field in it
    const ctx = { ...heroTerms(), premium_paise: 1, uin: "HACKED", product_id: "other", deductible_paise: 99, room_rent: { bands: [], proportionate_deduction: true }, copays: [], sublimits: [{ category: "other" }] };
    const { ft } = await finalTerms(app, proposalBody({ context: ctx }));
    expect(ft.terms_hash).toBe(vector(HERO).terms_hash);
  });

  it("room_rent_modified on a renewal returns match terms with scenario_not_applicable", async () => {
    const app = testServer();
    const base = (await post(app, "/v1/renewal-quotes", renewalBody())).json() as FinalTerms;
    expect(base.terms.action).toBe("renew");
    await put(app, "room_rent_modified");
    const res = await post(app, "/v1/renewal-quotes", renewalBody());
    const ft = res.json() as FinalTerms;
    expect(res.statusCode).toBe(200);
    expect(ft.terms).toEqual(base.terms);
    expect(ft.terms_hash).toBe(base.terms_hash);
    expect(ft.underwriting_note).toMatch(/^scenario_not_applicable: room_rent_modified/);
    expect(res.headers["x-sim-scenario"]).toBe("match");
    expect(res.headers["x-sim-scenario-requested"]).toBe("room_rent_modified");
  });

  it("hero: flipping the scenario after the proposal changes the final terms under the same quote_ref", async () => {
    const app = testServer();
    const { id, ft: first } = await finalTerms(app);
    await put(app, "room_rent_modified");
    const res = await app.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` });
    const ft = res.json() as FinalTerms;
    expect(ft.quote_ref).toBe(first.quote_ref);
    expect(ft.terms.premium_paise).toBe(4_940_000);
    expect(ft.terms.room_rent.bands[0].kind).toBe("single_private_ac");
    expect(ft.terms_hash).not.toBe(first.terms_hash);
    expect(res.headers["x-sim-scenario"]).toBe("room_rent_modified");
  });

  it("port_underwriting_loading raises the premium and adds the underwriting note", async () => {
    const app = testServer();
    await put(app, "port_underwriting_loading");
    const { ft } = await finalTerms(app, proposalBody({ action: "port", product_id: "test-other" }));
    expect(ft.terms.premium_paise).toBe(5_310_000); // 4,500,000 x 1.18
    expect(ft.underwriting_note!.startsWith("Accepted with 18% loading for MEMBER_02 (declared condition)")).toBe(true);
  });

  it("version_revised bumps the UIN version on a renewal", async () => {
    const app = testServer();
    await put(app, "version_revised");
    const ft = (await post(app, "/v1/renewal-quotes", renewalBody())).json() as FinalTerms;
    expect(ft.terms.uin).toBe("TSTHLIP00002V022526");
  });

  it("rejects raw identifiers: only tokens are accepted", async () => {
    const app = testServer();
    const res = await post(app, "/v1/proposals", proposalBody({ member_tokens: ["+919999999999"] }));
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("NOT_A_TOKEN");
    const res2 = await post(app, "/v1/renewal-quotes", renewalBody({ policy_token: "1234-5678" }));
    expect(res2.json().error.code).toBe("NOT_A_TOKEN");
  });

  it("validates the request and reports missing corpus data", async () => {
    const app = testServer();
    expect((await post(app, "/v1/proposals", proposalBody({ action: "renew" }))).json().error.code).toBe("VALIDATION_ERROR");
    expect((await post(app, "/v1/proposals", proposalBody({ sum_insured_paise: 12.5 }))).json().error.code).toBe("VALIDATION_ERROR");
    expect((await post(app, "/v1/proposals", proposalBody({ context: { ...heroContinuity(), members: [] } }))).json().error.code).toBe("VALIDATION_ERROR");
    const nf = await post(app, "/v1/proposals", proposalBody({ product_id: "nope" }));
    expect([nf.statusCode, nf.json().error.code]).toEqual([404, "PRODUCT_NOT_FOUND"]);
    const nq = await post(app, "/v1/proposals", proposalBody({ sum_insured_paise: 7 }));
    expect([nq.statusCode, nq.json().error.code]).toEqual([404, "QUOTE_NOT_FOUND"]);
    const np = await app.inject({ method: "GET", url: "/v1/proposals/prop_NOPE/final-terms" });
    expect([np.statusCode, np.json().error.code]).toEqual([404, "PROPOSAL_NOT_FOUND"]);
  });

  it("persists quotes and proposals to the data file across a restart", async () => {
    const dataFile = join(mkdtempSync(join(tmpdir(), "sim-restart-")), "insurer_sim.json");
    const a = testServer({ dataFile });
    const { id, ft } = await finalTerms(a);
    const b = testServer({ dataFile });
    const again = (await b.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` })).json() as FinalTerms;
    expect(again.quote_ref).toBe(ft.quote_ref);
    expect(again.terms_hash).toBe(ft.terms_hash);
  });
});
```

`test/scenario-route.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { testServer } from "./helpers.js";
import { proposalBody } from "./helpers.js";

describe("scenario control", () => {
  it("PUT /v1/_scenario returns 404 when DEMO_MODE is unset", async () => {
    const app = testServer({ demoMode: false });
    const put = await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "version_revised" } });
    expect(put.statusCode).toBe(404);
    expect(put.json().error.code).toBe("NOT_FOUND");
    expect((await app.inject({ method: "GET", url: "/v1/_scenario" })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/health" })).json().scenario).toBe("match");
  });

  it("GET returns the current scenario and PUT replaces it", async () => {
    const app = testServer();
    expect((await app.inject({ method: "GET", url: "/v1/_scenario" })).json()).toEqual({ scenario: "match", overrides: {}, source_type: "simulated_insurer" });
    const put = await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "port_underwriting_loading", overrides: { loading_percent: 25 } } });
    expect(put.json()).toEqual({ scenario: "port_underwriting_loading", overrides: { loading_percent: 25 }, source_type: "simulated_insurer" });
    expect((await app.inject({ method: "GET", url: "/health" })).json().scenario).toBe("port_underwriting_loading");
    const reset = await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "match" } });
    expect(reset.json().overrides).toEqual({});
  });

  it("rejects unknown scenarios and unknown override keys", async () => {
    const app = testServer();
    const bad = await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "bonus_reduced_after_claim" } });
    expect([bad.statusCode, bad.json().error.code]).toEqual([422, "VALIDATION_ERROR"]);
    const bad2 = await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "match", overrides: { premium: 1 } } });
    expect(bad2.statusCode).toBe(422);
  });

  it("applies overrides to the next final terms", async () => {
    const app = testServer();
    await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "room_rent_modified", overrides: { room_rent_discount_percent: 10 } } });
    const p = await app.inject({ method: "POST", url: "/v1/proposals", payload: proposalBody() });
    const ft = (await app.inject({ method: "GET", url: `/v1/proposals/${p.json().proposal_id}/final-terms` })).json();
    expect(ft.terms.premium_paise).toBe(4_680_000);
  });
});
```

Both test files share the request builders, so they live in `test/helpers.ts`, not in a test file. Append to `test/helpers.ts`:

```ts
/** Body of a proposal as S06's client sends it: `context` is the full approved ComparableTerms (the hero vector output). */
export const proposalBody = (over: Record<string, unknown> = {}) => {
  const t = heroTerms();
  return {
    action: "migrate", product_id: "test-flagship", sum_insured_paise: 100_000_000,
    member_tokens: t.member_tokens, persona_id: "persona_a", period_start: t.period_start, context: t, ...over,
  };
};
export const renewalBody = (over: Record<string, unknown> = {}) => {
  const { action: _action, ...rest } = proposalBody();
  return { ...rest, policy_token: "POLICY_01", ...over };
};
```

The test files above already import them from `./helpers.js`.

- [ ] **Step 2: Run and expect failure**

Run: `cd services/insurer-sim && pnpm test quotes scenario-route`
Expected: FAIL (404 for all `/v1/...` routes; `PUT /v1/_scenario` returns 404 so the `GET/PUT` tests fail, while the DEMO_MODE-off test may already pass, which is fine).

- [ ] **Step 3: Implement `src/validate.ts`**

```ts
import type { Action, CreditType, MemberTerms } from "@coverageos/contracts";
import { SimError } from "./errors.js";
import { SCENARIOS, type Continuity, type QuoteRequest, type ScenarioName, type ScenarioOverrides } from "./types.js";

const MEMBER_TOKEN = /^MEMBER_\d{2,}$/;
const POLICY_TOKEN = /^POLICY_\d{2,}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PRODUCT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const CREDIT = /^[a-z_]{1,40}$/;

export const bad = (field: string, message: string): SimError =>
  new SimError(422, "VALIDATION_ERROR", `${field}: ${message}`, { field });

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
export function str(v: unknown, field: string): string {
  if (typeof v !== "string" || v.length === 0 || v.length > 128) throw bad(field, "must be a non-empty string");
  return v;
}
export function int(v: unknown, field: string, min = 0): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min) throw bad(field, `must be an integer >= ${min}`);
  return v;
}
function token(v: unknown, field: string, re: RegExp): string {
  if (typeof v !== "string" || !re.test(v)) {
    throw new SimError(422, "NOT_A_TOKEN", `${field}: only vault tokens are accepted (for example MEMBER_01)`, { field });
  }
  return v;
}
function tokenList(v: unknown, field: string): string[] {
  if (!Array.isArray(v) || v.length === 0) throw bad(field, "must be a non-empty array of tokens");
  return v.map((t, i) => token(t, `${field}[${i}]`, MEMBER_TOKEN));
}

function parseMember(m: unknown, field: string): MemberTerms {
  if (!isObj(m)) throw bad(field, "must be an object");
  const pct = m.copay_percent_effective;
  if (typeof pct !== "number" || pct < 0 || pct > 100) throw bad(`${field}.copay_percent_effective`, "must be a number 0..100");
  return {
    member_token: token(m.member_token, `${field}.member_token`, MEMBER_TOKEN),
    copay_percent_effective: pct,
    ped_waiting_remaining_months: int(m.ped_waiting_remaining_months, `${field}.ped_waiting_remaining_months`),
    specific_waiting_remaining_months: int(m.specific_waiting_remaining_months, `${field}.specific_waiting_remaining_months`),
  };
}

/** `context` is the approved ComparableTerms; only its continuity-derived fields are read, every other key is ignored. */
function parseContinuity(ctx: unknown, topTokens: string[]): Continuity {
  if (!isObj(ctx)) throw bad("context", "must be an object");
  const tokens = ctx.member_tokens === undefined ? topTokens : tokenList(ctx.member_tokens, "context.member_tokens");
  if (!Array.isArray(ctx.members)) throw bad("context.members", "must be an array");
  const members = ctx.members.map((m, i) => parseMember(m, `context.members[${i}]`));
  if ([...members.map((m) => m.member_token)].sort().join() !== [...tokens].sort().join()) {
    throw bad("context.members", "member tokens must equal member_tokens");
  }
  if (!Array.isArray(ctx.credits_carried)) throw bad("context.credits_carried", "must be an array");
  const credits = ctx.credits_carried.map((c, i) => {
    if (typeof c !== "string" || !CREDIT.test(c)) throw bad(`context.credits_carried[${i}]`, "must be a snake_case string");
    return c as CreditType;
  });
  return { member_tokens: tokens, members, credits_carried: credits, cumulative_bonus_paise: int(ctx.cumulative_bonus_paise, "context.cumulative_bonus_paise") };
}

const PROPOSAL_ACTIONS: readonly string[] = ["migrate", "port", "si_change"];

export function parseQuoteRequest(body: unknown, kind: "renewal" | "proposal"): QuoteRequest {
  if (!isObj(body)) throw bad("body", "must be a JSON object");
  let action: Action;
  if (kind === "renewal") {
    token(body.policy_token, "policy_token", POLICY_TOKEN);
    action = "renew";
  } else {
    if (typeof body.action !== "string" || !PROPOSAL_ACTIONS.includes(body.action)) throw bad("action", "must be migrate, port or si_change");
    action = body.action as Action;
  }
  const productId = str(body.product_id, "product_id");
  if (!PRODUCT_ID.test(productId)) throw bad("product_id", "invalid id");
  const period = str(body.period_start, "period_start");
  if (!DATE.test(period)) throw bad("period_start", "must be YYYY-MM-DD");
  const memberTokens = tokenList(body.member_tokens, "member_tokens");
  return {
    action,
    product_id: productId,
    sum_insured_paise: int(body.sum_insured_paise, "sum_insured_paise", 1),
    persona_id: str(body.persona_id, "persona_id"),
    period_start: period,
    continuity: parseContinuity(body.context, memberTokens),
  };
}

export function parseScenarioBody(body: unknown): { scenario: ScenarioName; overrides: ScenarioOverrides } {
  if (!isObj(body)) throw bad("body", "must be a JSON object");
  if (typeof body.scenario !== "string" || !(SCENARIOS as readonly string[]).includes(body.scenario)) {
    throw bad("scenario", `must be one of ${SCENARIOS.join(", ")}`);
  }
  const overrides: ScenarioOverrides = {};
  if (body.overrides !== undefined) {
    if (!isObj(body.overrides)) throw bad("overrides", "must be an object");
    for (const [k, v] of Object.entries(body.overrides)) {
      if (k === "room_rent_discount_percent" || k === "loading_percent") {
        if (typeof v !== "number" || !(v > 0 && v < 100)) throw bad(`overrides.${k}`, "must be a number between 0 and 100");
        overrides[k] = v;
      } else if (k === "loaded_member_token") {
        overrides[k] = token(v, "overrides.loaded_member_token", MEMBER_TOKEN);
      } else {
        throw bad(`overrides.${k}`, "unknown override");
      }
    }
  }
  return { scenario: body.scenario as ScenarioName, overrides };
}
```

- [ ] **Step 4: Implement `src/quotes.ts`**

```ts
import { randomBytes } from "node:crypto";
import { termsHash } from "@coverageos/contracts";
import type { SimContext } from "./context.js";
import { findQuote } from "./corpus.js";
import { SimError } from "./errors.js";
import { applyScenario } from "./scenarios.js";
import { buildComparableTerms } from "./terms.js";
import type { QuoteRequest, StoredQuote } from "./types.js";

export function newIds(): { proposal_id: string; quote_ref: string } {
  const hex = randomBytes(6).toString("hex").toUpperCase();
  return { proposal_id: `prop_${hex}`, quote_ref: `qr_${hex}` };
}

export class QuoteService {
  constructor(private readonly ctx: SimContext) {}

  /** Rebuild final terms from the corpus and quotes, apply the scenario in force, optionally store under quote_ref. */
  build(req: QuoteRequest, quoteRef: string, persist: boolean): StoredQuote {
    const { corpus, config, scenarioState, store } = this.ctx;
    const product = corpus.products.get(req.product_id);
    if (!product) throw new SimError(404, "PRODUCT_NOT_FOUND", `no product ${req.product_id}`, { product_id: req.product_id });
    const quote = findQuote(corpus, req.product_id, req.persona_id, req.sum_insured_paise);
    if (!quote) {
      throw new SimError(404, "QUOTE_NOT_FOUND", "no captured quote for this product, persona and sum insured",
        { product_id: req.product_id, persona_id: req.persona_id, sum_insured_paise: req.sum_insured_paise });
    }
    // Product-derived fields come from the corpus and the quote; only the continuity half comes from the caller's context.
    const base = buildComparableTerms({ action: req.action, product, quote, period_start: req.period_start, continuity: req.continuity });
    const r = applyScenario({ scenario: scenarioState.scenario, action: req.action, terms: base, product, overrides: scenarioState.overrides });
    const stored: StoredQuote = {
      quote_ref: quoteRef,
      request: req,
      scenario: r.applied,
      scenario_note: r.note,
      final_terms: {
        quote_ref: quoteRef,
        terms: r.terms,
        terms_hash: termsHash(r.terms),
        underwriting_note: r.underwriting_note,
        pay_url: `${config.publicBaseUrl}/v1/quotes/${quoteRef}/pay`,
        source_type: "simulated_insurer",
        fetched_at: config.now().toISOString(),
      },
    };
    if (persist) store.putQuote(stored);
    return stored;
  }

  /** Applies the scenario in force now. Once issued, the quote is frozen and returned as stored. */
  finalTermsForProposal(id: string): StoredQuote {
    const p = this.ctx.store.getProposal(id);
    if (!p) throw new SimError(404, "PROPOSAL_NOT_FOUND", `no proposal ${id}`, { proposal_id: id });
    const frozen = this.ctx.store.getIssuance(p.quote_ref) ? this.ctx.store.getQuote(p.quote_ref) : undefined;
    return frozen ?? this.build(p.request, p.quote_ref, true);
  }
}
```

- [ ] **Step 5: Implement routes and register them**

`src/routes/quotes.ts`:

```ts
import type { FastifyInstance, FastifyReply } from "fastify";
import type { SimContext } from "../context.js";
import { QuoteService, newIds } from "../quotes.js";
import type { StoredQuote } from "../types.js";
import { parseQuoteRequest } from "../validate.js";

function sendFinalTerms(reply: FastifyReply, ctx: SimContext, s: StoredQuote) {
  reply.header("x-sim-scenario", s.scenario);
  reply.header("x-sim-scenario-requested", ctx.scenarioState.scenario);
  if (s.scenario_note) reply.header("x-sim-scenario-note", s.scenario_note);
  return reply.send(s.final_terms);
}

export function registerQuoteRoutes(app: FastifyInstance, ctx: SimContext): void {
  const svc = new QuoteService(ctx);

  app.post("/v1/renewal-quotes", async (req, reply) => {
    const parsed = parseQuoteRequest(req.body, "renewal");
    const ids = newIds();
    return sendFinalTerms(reply, ctx, svc.build(parsed, ids.quote_ref, true));
  });

  app.post("/v1/proposals", async (req) => {
    const parsed = parseQuoteRequest(req.body, "proposal");
    const ids = newIds();
    svc.build(parsed, ids.quote_ref, false); // fail early on unknown product or quote
    ctx.store.putProposal({ proposal_id: ids.proposal_id, quote_ref: ids.quote_ref, request: parsed });
    return { proposal_id: ids.proposal_id, source_type: "simulated_insurer" };
  });

  app.get<{ Params: { id: string } }>("/v1/proposals/:id/final-terms", async (req, reply) =>
    sendFinalTerms(reply, ctx, svc.finalTermsForProposal(req.params.id)));
}
```

`src/routes/scenario.ts`:

```ts
import type { FastifyInstance } from "fastify";
import type { SimContext } from "../context.js";
import { parseScenarioBody } from "../validate.js";

/** Registered only when DEMO_MODE=1; otherwise the route does not exist and the server answers 404. */
export function registerScenarioRoutes(app: FastifyInstance, ctx: SimContext): void {
  if (!ctx.config.demoMode) return;
  const view = () => ({ ...ctx.scenarioState, source_type: "simulated_insurer" });
  app.get("/v1/_scenario", async () => view());
  app.put("/v1/_scenario", async (req) => {
    ctx.scenarioState = parseScenarioBody(req.body);
    return view();
  });
}
```

`SimContext.scenarioState` is reassigned, so make sure `context.ts` declares it as a mutable property (it does: it is a plain interface field).

In `src/server.ts` add the imports and, under the `registerHealth(app, ctx);` line:

```ts
import { registerQuoteRoutes } from "./routes/quotes.js";
import { registerScenarioRoutes } from "./routes/scenario.js";
// ...
  registerHealth(app, ctx);
  registerScenarioRoutes(app, ctx);
  registerQuoteRoutes(app, ctx);
```

- [ ] **Step 6: Run and expect pass**

Run: `cd services/insurer-sim && pnpm test && pnpm typecheck`
Expected: all PASS, including `match: proposal final-terms hash equals the shared vector hash` (hash `sha256:292c74113cd66156e4b03b5edb139d3be21788eb4ce0bd4916cde6183e3ec894`).

- [ ] **Step 7: Commit**

```bash
git add services/insurer-sim
git commit -m "insurer-sim: renewal-quotes, proposals and final-terms routes; DEMO_MODE-gated scenario control"
```

---

### Task S10.4a: Issuance store and the `/issue` and `/issuance` routes

**Files:**
- Create: `src/issuance.ts`, `src/routes/issuance.ts`, `test/issuance.test.ts`
- Modify: `src/server.ts`

**Interfaces:**
- Consumes: `SimStore.getQuote/putIssuance/getIssuance` (S10.1), `QuoteService` output stored by S10.3b, `SimError`, `bad/isObj/str` from `validate.ts`.
- Produces: `issueFor(ctx, quote_ref, payment_ref, terms_hash) -> {record, replay}` (also called by the pay route in S10.4b/c); `issuanceBody(record)`; routes `POST /v1/quotes/:quote_ref/issue`, `GET /v1/quotes/:quote_ref/issuance`.

**HTTP examples**

`POST /v1/quotes/qr_3F9A1C0D22B7/issue`

```json
{ "terms_hash": "sha256:292c74113cd66156e4b03b5edb139d3be21788eb4ce0bd4916cde6183e3ec894", "payment_ref": "pine_order_v1-2609200712-aa-1" }
```

Response 200 (also the response of an idempotent replay with the same `payment_ref`, and of `GET /v1/quotes/qr_3F9A1C0D22B7/issuance`):

```json
{ "issuance": { "simulated_policy_ref": "SIM-3F9A1C0D22B7", "period_start": "2026-11-01", "period_end": "2027-10-31",
                "product_id": "test-flagship", "uin": "TSTHLIP00002V012526",
                "sum_insured_paise": 100000000, "premium_paise": 5200000 },
  "payment_ref": "pine_order_v1-2609200712-aa-1", "issued_at": "2026-09-25T10:00:00.000Z",
  "source_type": "simulated_insurer" }
```

Errors: 409 `TERMS_HASH_MISMATCH` (details `{presented, current}`, nothing stored); 409 `ALREADY_ISSUED` (different `payment_ref`, details `{quote_ref}`); 404 `QUOTE_NOT_FOUND`; `GET` before issuance 404 `ISSUANCE_NOT_FOUND`; 422 `VALIDATION_ERROR`.

- [ ] **Step 1: Write the failing tests**

`test/issuance.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type { FinalTerms } from "@coverageos/contracts";
import { FIXED_NOW, proposalBody, testServer } from "./helpers.js";
import { addYearMinusDay } from "../src/issuance.js";

async function quote(app: FastifyInstance, body = proposalBody()): Promise<{ id: string; ft: FinalTerms }> {
  const id = (await app.inject({ method: "POST", url: "/v1/proposals", payload: body })).json().proposal_id as string;
  const ft = (await app.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` })).json() as FinalTerms;
  return { id, ft };
}
const issue = (app: FastifyInstance, ref: string, terms_hash: string, payment_ref: string) =>
  app.inject({ method: "POST", url: `/v1/quotes/${ref}/issue`, payload: { terms_hash, payment_ref } });

describe("issue and issuance routes", () => {
  it("issues a simulated policy for the stored terms", async () => {
    const app = testServer();
    const { ft } = await quote(app);
    const res = await issue(app, ft.quote_ref, ft.terms_hash, "pay_1");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      issuance: {
        simulated_policy_ref: `SIM-${ft.quote_ref.slice(3)}`, period_start: "2026-11-01", period_end: "2027-10-31",
        product_id: "test-flagship", uin: "TSTHLIP00002V012526", sum_insured_paise: 100_000_000, premium_paise: 5_200_000,
      },
      payment_ref: "pay_1", issued_at: FIXED_NOW.toISOString(), source_type: "simulated_insurer",
    });
    expect(res.headers["x-coverageos-source"]).toBe("simulated_insurer");
  });

  it("is idempotent by payment_ref: a replay returns the same 200", async () => {
    const app = testServer();
    const { ft } = await quote(app);
    const a = await issue(app, ft.quote_ref, ft.terms_hash, "pay_1");
    const b = await issue(app, ft.quote_ref, ft.terms_hash, "pay_1");
    expect(b.statusCode).toBe(200);
    expect(b.json()).toEqual(a.json());
  });

  it("returns 409 ALREADY_ISSUED for a different payment_ref", async () => {
    const app = testServer();
    const { ft } = await quote(app);
    await issue(app, ft.quote_ref, ft.terms_hash, "pay_1");
    const res = await issue(app, ft.quote_ref, ft.terms_hash, "pay_2");
    expect([res.statusCode, res.json().error.code]).toEqual([409, "ALREADY_ISSUED"]);
    expect((await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` })).json().payment_ref).toBe("pay_1");
  });

  it("returns 409 TERMS_HASH_MISMATCH and stores nothing when the hash is not the current one", async () => {
    const app = testServer();
    const { ft } = await quote(app);
    const other = "sha256:" + "0".repeat(64);
    const res = await issue(app, ft.quote_ref, other, "pay_1");
    expect([res.statusCode, res.json().error.code]).toEqual([409, "TERMS_HASH_MISMATCH"]);
    expect(res.json().error.details).toEqual({ presented: other, current: ft.terms_hash });
    expect((await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` })).statusCode).toBe(404);
  });

  it("GET issuance is 404 before issuing and returns the stored issuance after", async () => {
    const app = testServer();
    const { ft } = await quote(app);
    const before = await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` });
    expect([before.statusCode, before.json().error.code]).toEqual([404, "ISSUANCE_NOT_FOUND"]);
    const issued = await issue(app, ft.quote_ref, ft.terms_hash, "pay_1");
    const after = await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` });
    expect(after.json()).toEqual(issued.json());
  });

  it("404s an unknown quote and validates the body", async () => {
    const app = testServer();
    expect((await issue(app, "qr_NOPE", "sha256:x", "p")).json().error.code).toBe("QUOTE_NOT_FOUND");
    const { ft } = await quote(app);
    const res = await app.inject({ method: "POST", url: `/v1/quotes/${ft.quote_ref}/issue`, payload: { terms_hash: ft.terms_hash } });
    expect([res.statusCode, res.json().error.code]).toEqual([422, "VALIDATION_ERROR"]);
  });

  it("issues the mutated premium and UIN, freezes the quote, and survives a restart", async () => {
    const dataFile = join(mkdtempSync(join(tmpdir(), "sim-issue-")), "insurer_sim.json");
    const a = testServer({ dataFile });
    await a.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "room_rent_modified" } });
    const { id, ft } = await quote(a);
    const res = await issue(a, ft.quote_ref, ft.terms_hash, "pay_1");
    expect(res.json().issuance.premium_paise).toBe(4_940_000);
    // frozen: flipping the scenario no longer changes what the proposal returns
    await a.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "version_revised" } });
    const again = (await a.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` })).json() as FinalTerms;
    expect(again.terms_hash).toBe(ft.terms_hash);
    // restart
    const b = testServer({ dataFile });
    const replay = await issue(b, ft.quote_ref, ft.terms_hash, "pay_1");
    expect(replay.json()).toEqual(res.json());
  });

  it("computes period_end as one year minus a day", () => {
    expect(addYearMinusDay("2026-11-01")).toBe("2027-10-31");
    expect(addYearMinusDay("2028-02-29")).toBe("2029-02-28");
    expect(addYearMinusDay("2026-01-01")).toBe("2026-12-31");
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `cd services/insurer-sim && pnpm test issuance`
Expected: FAIL with `Cannot find module '../src/issuance.js'`.

- [ ] **Step 3: Implement `src/issuance.ts`**

```ts
import type { SimContext } from "./context.js";
import { SimError } from "./errors.js";
import type { IssuanceRecord } from "./types.js";

export function addYearMinusDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y + 1, m - 1, d - 1)).toISOString().slice(0, 10);
}

export function issuanceBody(r: IssuanceRecord) {
  return { issuance: r.issuance, payment_ref: r.payment_ref, issued_at: r.issued_at, source_type: "simulated_insurer" };
}

/** The one place a policy is issued. Called by POST /issue and by the P3P pay route. */
export function issueFor(ctx: SimContext, quoteRef: string, paymentRef: string, presentedHash: string): { record: IssuanceRecord; replay: boolean } {
  const quote = ctx.store.getQuote(quoteRef);
  if (!quote) throw new SimError(404, "QUOTE_NOT_FOUND", `no quote ${quoteRef}`, { quote_ref: quoteRef });
  const current = quote.final_terms.terms_hash;
  if (presentedHash !== current) {
    throw new SimError(409, "TERMS_HASH_MISMATCH", "terms hash is not the hash of the stored quote", { presented: presentedHash, current });
  }
  const existing = ctx.store.getIssuance(quoteRef);
  if (existing) {
    if (existing.payment_ref === paymentRef) return { record: existing, replay: true };
    throw new SimError(409, "ALREADY_ISSUED", "a policy was already issued for this quote", { quote_ref: quoteRef });
  }
  const t = quote.final_terms.terms;
  const record: IssuanceRecord = {
    quote_ref: quoteRef,
    payment_ref: paymentRef,
    terms_hash: current,
    issued_at: ctx.config.now().toISOString(),
    issuance: {
      simulated_policy_ref: `SIM-${quoteRef.replace(/^qr_/, "")}`,
      period_start: t.period_start,
      period_end: addYearMinusDay(t.period_start),
      product_id: t.product_id,
      uin: t.uin,
      sum_insured_paise: t.sum_insured_paise,
      premium_paise: t.premium_paise,
    },
  };
  ctx.store.putIssuance(record);
  return { record, replay: false };
}
```

`src/routes/issuance.ts`:

```ts
import type { FastifyInstance } from "fastify";
import type { SimContext } from "../context.js";
import { SimError } from "../errors.js";
import { issuanceBody, issueFor } from "../issuance.js";
import { bad, isObj, str } from "../validate.js";

export function registerIssuanceRoutes(app: FastifyInstance, ctx: SimContext): void {
  app.post<{ Params: { quote_ref: string } }>("/v1/quotes/:quote_ref/issue", async (req) => {
    if (!isObj(req.body)) throw bad("body", "must be a JSON object");
    const termsHash = str(req.body.terms_hash, "terms_hash");
    const paymentRef = str(req.body.payment_ref, "payment_ref");
    return issuanceBody(issueFor(ctx, req.params.quote_ref, paymentRef, termsHash).record);
  });

  app.get<{ Params: { quote_ref: string } }>("/v1/quotes/:quote_ref/issuance", async (req) => {
    const rec = ctx.store.getIssuance(req.params.quote_ref);
    if (!rec) throw new SimError(404, "ISSUANCE_NOT_FOUND", "no issuance for this quote", { quote_ref: req.params.quote_ref });
    return issuanceBody(rec);
  });
}
```

In `src/server.ts` add `import { registerIssuanceRoutes } from "./routes/issuance.js";` and `registerIssuanceRoutes(app, ctx);` after `registerQuoteRoutes(app, ctx);`.

- [ ] **Step 4: Run and expect pass**

Run: `cd services/insurer-sim && pnpm test && pnpm typecheck`
Expected: all PASS (8 issuance tests). The restart test relies on the file store from S10.1.

- [ ] **Step 5: Commit**

```bash
git add services/insurer-sim
git commit -m "insurer-sim: idempotent quote issue route and issuance lookup"
```

---

### Task S10.4b: P3P merchant pay route in mock mode

**Files:**
- Create: `src/merchant/types.ts`, `src/merchant/common.ts`, `src/merchant/mock.ts`, `src/merchant/index.ts`, `src/routes/pay.ts`, `test/pay.test.ts`
- Modify: `src/context.ts`, `src/server.ts`, `test/helpers.ts`

**Interfaces:**
- Consumes: `issueFor`, `issuanceBody` (S10.4a); `SimContext`, `StoredQuote`; `SimConfig.mockSecret/now`.
- Produces:
  - `MerchantEngine { mode; decide(quote: MerchantQuote, h: PayHeaders) -> Promise<MerchantOutcome> }`, where `MerchantOutcome = {kind:"respond", status, headers, body} | {kind:"paid", receiptHeader, paymentRef}`.
  - `termsResource(quote)`, `committedTermsHash(challenge)` (same convention as the spike merchant).
  - `createMockMerchant(secret, now)`, `createMerchant(config)`.
  - `POST /v1/quotes/:quote_ref/pay`.
  - `buildServer(overrides, deps: {merchant?: MerchantEngine | null})`.

The mock speaks the exact wire format `p3p-server-sdk` produces (challenge shape, HMAC id `ch_` + HMAC-SHA256 over `realm|intent|b64url(request)|expires` keyed `p3p-challenge-v1:<secret>`, `WWW-Authenticate: Payment <b64url>`, `P3P-Credential: Payment <b64url {challenge, source, payload}>`, `Payment-Receipt: Payment <b64url>`), so the S07 mock client and the real `p3p-client-sdk` both work against it. S07's mock must present a credential of this shape.

**HTTP examples**

Header `X-CoverageOS-Terms-Hash: sha256:292c...c894` on every request. Step 1, no credential: 402, `WWW-Authenticate: Payment eyJ...`, `content-type: application/problem+json`, body

```json
{ "type": "insurer-sim-mock/errors/payment-required", "title": "Payment Required", "status": 402,
  "detail": "This resource requires payment of 52000.00 INR", "challengeId": "ch_9c1e..." }
```

the decoded challenge is `{"id":"ch_9c1e...","realm":"insurer-sim-mock","intent":"charge","request":{"scheme":"exact","amount":"52000.00","currency":"INR","resource":"/v1/quotes/qr_3F9A1C0D22B7/pay?terms_hash=sha256:292c...c894","availablePaymentMethods":["OTM"]},"expires":"2026-09-25T10:05:00.000Z"}`.

Step 2, with `P3P-Credential: Payment <b64url {"challenge":{...},"source":"PHONE_01","payload":{"type":"token","token":"ptok_mock_1","payment_method":"OTM","mobile_number":"PHONE_01"}}>`: 200, header `Payment-Receipt: Payment <b64url>` decoding to `{"status":"success","timestamp":"2026-09-25T10:00:00.000Z","reference":"mock_cap_5d41402abc4b","challengeId":"ch_9c1e...","orderId":"mock-order-5d41402abc4b","merchantOrderReference":"qr_3F9A1C0D22B7","settlement":{"amount":"52000.00","currency":"INR"},"paymentGateway":"PINE LABS ONLINE (mock)","paymentMethod":"OTM"}`, body as in the S10.4a issuance response.

Errors: 409 `TERMS_HASH_MISMATCH` (wrong or missing header; no challenge issued), 409 `ALREADY_ISSUED` (no challenge issued), 404 `QUOTE_NOT_FOUND`, 501 `MERCHANT_MODE_NO_P3P` (`PINE_MODE=fallback_checkout`: payments uses `/issue` instead), 402 with a fresh challenge and `detail` for any invalid credential (tampered, expired, wrong resource, wrong amount, no token).

- [ ] **Step 1: Write the failing tests**

Append to `test/helpers.ts`:

```ts
import type { FinalTerms } from "@coverageos/contracts";

export async function newQuote(app: FastifyInstance, body: Record<string, unknown> = proposalBody()): Promise<FinalTerms> {
  const id = (await app.inject({ method: "POST", url: "/v1/proposals", payload: body })).json().proposal_id as string;
  return (await app.inject({ method: "GET", url: `/v1/proposals/${id}/final-terms` })).json() as FinalTerms;
}

export const decodeB64Json = (s: string): Record<string, any> =>
  JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

/** Client side of the mock 402 cycle. `tamper` edits the decoded challenge before it is echoed back. */
export async function payCycle(app: FastifyInstance, ref: string, hash: string, tamper?: (c: Record<string, any>) => void) {
  const url = `/v1/quotes/${ref}/pay`;
  const headers = { "x-coverageos-terms-hash": hash };
  const r1 = await app.inject({ method: "POST", url, headers });
  const challenge = decodeB64Json(String(r1.headers["www-authenticate"]).slice("Payment ".length));
  tamper?.(challenge);
  const credential = "Payment " + Buffer.from(JSON.stringify({
    challenge, source: "PHONE_01",
    payload: { type: "token", token: "ptok_mock_1", payment_method: "OTM", mobile_number: "PHONE_01" },
  })).toString("base64url");
  const r2 = await app.inject({ method: "POST", url, headers: { ...headers, "p3p-credential": credential } });
  return { r1, r2, challenge };
}
```

`test/pay.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import type { MerchantEngine } from "../src/merchant/types.js";
import { FIXED_NOW, decodeB64Json, newQuote, payCycle, testServer } from "./helpers.js";

const spyMerchant = (): MerchantEngine & { calls: number } => {
  const m = { calls: 0, mode: "mock" as const, decide: async () => { m.calls += 1; throw new Error("must not be called"); } };
  return m;
};
const pay = (app: ReturnType<typeof testServer>, ref: string, hash?: string, extra: Record<string, string> = {}) =>
  app.inject({ method: "POST", url: `/v1/quotes/${ref}/pay`, headers: { ...(hash ? { "x-coverageos-terms-hash": hash } : {}), ...extra } });

describe("P3P merchant route (mock mode)", () => {
  it("wrong terms hash returns 409 and never issues a 402", async () => {
    const spy = spyMerchant();
    const app = testServer({}, { merchant: spy });
    const ft = await newQuote(app);
    const res = await pay(app, ft.quote_ref, "sha256:" + "0".repeat(64));
    expect([res.statusCode, res.json().error.code]).toEqual([409, "TERMS_HASH_MISMATCH"]);
    expect(res.headers["www-authenticate"]).toBeUndefined();
    expect(spy.calls).toBe(0);
    const missing = await pay(app, ft.quote_ref);
    expect(missing.statusCode).toBe(409);
    expect(spy.calls).toBe(0);
  });

  it("without a credential the route answers 402 with a challenge committed to the terms and the premium", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    const res = await pay(app, ft.quote_ref, ft.terms_hash);
    expect(res.statusCode).toBe(402);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    const ch = decodeB64Json(String(res.headers["www-authenticate"]).slice("Payment ".length));
    expect(ch.request.amount).toBe("52000.00");
    expect(ch.request.currency).toBe("INR");
    expect(ch.request.resource).toBe(`/v1/quotes/${ft.quote_ref}/pay?terms_hash=${ft.terms_hash}`);
    expect(ch.id).toMatch(/^ch_[0-9a-f]{64}$/);
    expect(res.json()).toMatchObject({ status: 402, challengeId: ch.id });
  });

  it("mock-mode cycle completes and returns a Payment-Receipt and issuance", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    const { r1, r2, challenge } = await payCycle(app, ft.quote_ref, ft.terms_hash);
    expect(r1.statusCode).toBe(402);
    expect(r2.statusCode).toBe(200);
    const receipt = decodeB64Json(String(r2.headers["payment-receipt"]).slice("Payment ".length));
    expect(receipt).toMatchObject({
      status: "success", challengeId: challenge.id, merchantOrderReference: ft.quote_ref,
      settlement: { amount: "52000.00", currency: "INR" }, paymentMethod: "OTM",
    });
    expect(r2.json().issuance).toMatchObject({ premium_paise: 5_200_000, product_id: "test-flagship", sum_insured_paise: 100_000_000 });
    const stored = await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` });
    expect(stored.json().payment_ref).toBe(receipt.reference);
  });

  it("charges the mutated premium after a scenario flip", async () => {
    const app = testServer();
    await app.inject({ method: "PUT", url: "/v1/_scenario", payload: { scenario: "room_rent_modified" } });
    const ft = await newQuote(app);
    const { r1, r2 } = await payCycle(app, ft.quote_ref, ft.terms_hash);
    expect(decodeB64Json(String(r1.headers["www-authenticate"]).slice(8)).request.amount).toBe("49400.00");
    expect(r2.json().issuance.premium_paise).toBe(4_940_000);
  });

  it("a tampered challenge gets a fresh 402 and no issuance", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    const { r2 } = await payCycle(app, ft.quote_ref, ft.terms_hash, (c) => { c.request.amount = "1.00"; });
    expect(r2.statusCode).toBe(402);
    expect(r2.json().detail).toMatch(/invalid credential/);
    expect((await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` })).statusCode).toBe(404);
  });

  it("an expired challenge gets a fresh 402", async () => {
    let now = FIXED_NOW;
    const app = testServer({ now: () => now });
    const ft = await newQuote(app);
    const r1 = await pay(app, ft.quote_ref, ft.terms_hash);
    const challenge = decodeB64Json(String(r1.headers["www-authenticate"]).slice(8));
    now = new Date(FIXED_NOW.getTime() + 301_000);
    const credential = "Payment " + Buffer.from(JSON.stringify({ challenge, source: "PHONE_01",
      payload: { type: "token", token: "ptok_mock_1", payment_method: "OTM" } })).toString("base64url");
    const r2 = await pay(app, ft.quote_ref, ft.terms_hash, { "p3p-credential": credential });
    expect(r2.statusCode).toBe(402);
    expect(r2.json().detail).toMatch(/expired/);
  });

  it("a credential without a payment token is refused with a 402", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    const r1 = await pay(app, ft.quote_ref, ft.terms_hash);
    const challenge = decodeB64Json(String(r1.headers["www-authenticate"]).slice(8));
    const credential = "Payment " + Buffer.from(JSON.stringify({ challenge, source: "PHONE_01", payload: { type: "token", token: "", payment_method: "OTM" } })).toString("base64url");
    expect((await pay(app, ft.quote_ref, ft.terms_hash, { "p3p-credential": credential })).statusCode).toBe(402);
    expect((await pay(app, ft.quote_ref, ft.terms_hash, { "p3p-credential": "garbage" })).statusCode).toBe(402);
  });

  it("after issuance the pay route answers 409 ALREADY_ISSUED without a challenge", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    await payCycle(app, ft.quote_ref, ft.terms_hash);
    const res = await pay(app, ft.quote_ref, ft.terms_hash);
    expect([res.statusCode, res.json().error.code]).toEqual([409, "ALREADY_ISSUED"]);
    expect(res.headers["www-authenticate"]).toBeUndefined();
  });

  it("accepts a POST with content-type json and an empty body, and 404s an unknown quote", async () => {
    const app = testServer();
    const ft = await newQuote(app);
    const res = await app.inject({ method: "POST", url: `/v1/quotes/${ft.quote_ref}/pay`,
      headers: { "content-type": "application/json", "x-coverageos-terms-hash": ft.terms_hash } });
    expect(res.statusCode).toBe(402);
    expect((await pay(app, "qr_NOPE", "sha256:x")).json().error.code).toBe("QUOTE_NOT_FOUND");
  });

  it("fallback_checkout mode has no P3P route: 501", async () => {
    const app = testServer({ merchantMode: "fallback_checkout" });
    const ft = await newQuote(app);
    const res = await pay(app, ft.quote_ref, ft.terms_hash);
    expect([res.statusCode, res.json().error.code]).toEqual([501, "MERCHANT_MODE_NO_P3P"]);
    expect((await app.inject({ method: "GET", url: "/health" })).json().merchant_mode).toBe("fallback_checkout");
  });
});
```

- [ ] **Step 2: Run and expect failure**

Run: `cd services/insurer-sim && pnpm test pay.test`
Expected: FAIL with `Cannot find module '../src/merchant/types.js'`.

- [ ] **Step 3: Implement the merchant modules**

`src/merchant/types.ts`:

```ts
import type { MerchantMode } from "../types.js";

export interface MerchantQuote { quote_ref: string; premium_paise: number; terms_hash: string }
export interface PayHeaders { credential?: string; grantexToken?: string }

export type MerchantOutcome =
  | { kind: "respond"; status: number; headers: Record<string, string>; body: unknown }
  | { kind: "paid"; receiptHeader: string; paymentRef: string };

export interface MerchantEngine {
  mode: MerchantMode;
  decide(quote: MerchantQuote, headers: PayHeaders): Promise<MerchantOutcome>;
}
```

`src/merchant/common.ts` (same convention as `services/payments/spike/merchant.mjs`: the terms hash is inside the challenge `resource`, which is inside the challenge HMAC):

```ts
import type { MerchantQuote } from "./types.js";

export const termsResource = (q: MerchantQuote): string => `/v1/quotes/${q.quote_ref}/pay?terms_hash=${q.terms_hash}`;

export const committedTermsHash = (challenge: { request: { resource: string } }): string | null =>
  new URL(challenge.request.resource, "http://x").searchParams.get("terms_hash");

export const b64urlJson = (v: unknown): string => Buffer.from(JSON.stringify(v), "utf8").toString("base64url");

export function decodeB64Json(s: string): unknown {
  return JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
}

export const majorUnits = (paise: number): string => (paise / 100).toFixed(2);
```

`src/merchant/mock.ts`:

```ts
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { b64urlJson, decodeB64Json, majorUnits, termsResource } from "./common.js";
import type { MerchantEngine, MerchantOutcome, MerchantQuote } from "./types.js";

const REALM = "insurer-sim-mock";
const EXPIRY_SECONDS = 300;
const METHODS = ["OTM"];

const challengeId = (secret: string, realm: string, intent: string, requestB64: string, expires: string): string =>
  "ch_" + createHmac("sha256", `p3p-challenge-v1:${secret}`).update(`${realm}|${intent}|${requestB64}|${expires}`).digest("hex");

interface Challenge { id: string; realm: string; intent: string; request: { amount: string; currency: string; resource: string; availablePaymentMethods: string[] }; expires: string }
interface Credential { challenge: Challenge; source?: string; payload?: { type?: string; token?: string; payment_method?: string } }

export function createMockMerchant(secret: string, now: () => Date): MerchantEngine {
  function challengeResponse(q: MerchantQuote, detail?: string): MerchantOutcome {
    const request = {
      scheme: "exact", amount: majorUnits(q.premium_paise), currency: "INR",
      resource: termsResource(q), availablePaymentMethods: METHODS,
    };
    const expires = new Date(now().getTime() + EXPIRY_SECONDS * 1000).toISOString();
    const id = challengeId(secret, REALM, "charge", b64urlJson(request), expires);
    const challenge = { id, realm: REALM, intent: "charge", request, expires };
    return {
      kind: "respond", status: 402,
      headers: { "www-authenticate": `Payment ${b64urlJson(challenge)}`, "content-type": "application/problem+json" },
      body: {
        type: `${REALM}/errors/payment-required`, title: "Payment Required", status: 402,
        detail: detail ?? `This resource requires payment of ${request.amount} INR`, challengeId: id,
      },
    };
  }

  /** Returns a reason string when the credential is not acceptable, else null. */
  function verify(q: MerchantQuote, cred: Credential): string | null {
    const c = cred.challenge;
    if (!c?.request) return "credential has no challenge";
    const expected = challengeId(secret, c.realm, c.intent, b64urlJson(c.request), c.expires);
    const a = Buffer.from(expected), b = Buffer.from(String(c.id));
    if (a.length !== b.length || !timingSafeEqual(a, b)) return "challenge signature does not match";
    if (Date.parse(c.expires) <= now().getTime()) return "challenge expired";
    if (c.request.resource !== termsResource(q)) return "challenge resource is not this quote and terms";
    if (c.request.amount !== majorUnits(q.premium_paise)) return "challenge amount is not the quote premium";
    const p = cred.payload;
    if (p?.type !== "token" || !p.token) return "credential carries no payment token";
    if (!p.payment_method || !c.request.availablePaymentMethods.includes(p.payment_method)) return "payment method not accepted";
    return null;
  }

  return {
    mode: "mock",
    async decide(q, h) {
      if (!h.credential) return challengeResponse(q);
      let cred: Credential;
      try {
        if (!h.credential.startsWith("Payment ")) throw new Error("bad prefix");
        cred = decodeB64Json(h.credential.slice("Payment ".length)) as Credential;
      } catch {
        return challengeResponse(q, "invalid credential: not a Payment credential");
      }
      const reason = verify(q, cred);
      if (reason) return challengeResponse(q, `invalid credential: ${reason}`);
      const tag = createHash("sha256").update(q.quote_ref).digest("hex").slice(0, 12);
      const reference = `mock_cap_${tag}`;
      const receipt = {
        status: "success", timestamp: now().toISOString(), reference, challengeId: cred.challenge.id,
        orderId: `mock-order-${tag}`, merchantOrderReference: q.quote_ref,
        settlement: { amount: majorUnits(q.premium_paise), currency: "INR" },
        paymentGateway: "PINE LABS ONLINE (mock)", paymentMethod: cred.payload?.payment_method ?? "OTM",
      };
      return { kind: "paid", receiptHeader: `Payment ${b64urlJson(receipt)}`, paymentRef: reference };
    },
  };
}
```

`src/merchant/index.ts`:

```ts
import type { SimConfig } from "../config.js";
import { createMockMerchant } from "./mock.js";
import type { MerchantEngine } from "./types.js";

/** null means the mode has no P3P merchant (fallback_checkout: payments calls /issue instead). */
export function createMerchant(config: SimConfig): MerchantEngine | null {
  if (config.merchantMode === "mock") return createMockMerchant(config.mockSecret, config.now);
  return null; // sandbox is added in Task S10.4c
}
```

`src/routes/pay.ts`:

```ts
import type { FastifyInstance } from "fastify";
import type { SimContext } from "../context.js";
import { SimError } from "../errors.js";
import { issuanceBody, issueFor } from "../issuance.js";

const header = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

export function registerPayRoute(app: FastifyInstance, ctx: SimContext): void {
  app.post<{ Params: { quote_ref: string } }>("/v1/quotes/:quote_ref/pay", async (req, reply) => {
    const ref = req.params.quote_ref;
    const quote = ctx.store.getQuote(ref);
    if (!quote) throw new SimError(404, "QUOTE_NOT_FOUND", `no quote ${ref}`, { quote_ref: ref });

    // 1. Terms check comes first: on mismatch there is no 402 and the payment rail is never touched.
    const current = quote.final_terms.terms_hash;
    const presented = header(req.headers["x-coverageos-terms-hash"]);
    if (presented !== current) {
      throw new SimError(409, "TERMS_HASH_MISMATCH", "X-CoverageOS-Terms-Hash is not the hash of the stored quote",
        { presented: presented ?? null, current });
    }
    // 2. Never start a second payment for an issued quote.
    if (ctx.store.getIssuance(ref)) throw new SimError(409, "ALREADY_ISSUED", "a policy was already issued for this quote", { quote_ref: ref });
    if (!ctx.merchant) {
      throw new SimError(501, "MERCHANT_MODE_NO_P3P", `merchant_mode ${ctx.config.merchantMode} has no P3P pay route; use POST /issue`, { merchant_mode: ctx.config.merchantMode });
    }

    const outcome = await ctx.merchant.decide(
      { quote_ref: ref, premium_paise: quote.final_terms.terms.premium_paise, terms_hash: current },
      { credential: header(req.headers["p3p-credential"]), grantexToken: header(req.headers["x-grantex-token"]) },
    );
    if (outcome.kind === "respond") return reply.status(outcome.status).headers(outcome.headers).send(outcome.body);

    const { record } = issueFor(ctx, ref, outcome.paymentRef, current);
    return reply.status(200).header("payment-receipt", outcome.receiptHeader).send(issuanceBody(record));
  });
}
```

Modify `src/context.ts`: add the merchant.

```ts
import type { SimConfig } from "./config.js";
import { loadCorpus, type Corpus } from "./corpus.js";
import { createMerchant } from "./merchant/index.js";
import type { MerchantEngine } from "./merchant/types.js";
import { SimStore } from "./store.js";
import type { ScenarioState } from "./types.js";

export interface SimContext {
  config: SimConfig;
  store: SimStore;
  corpus: Corpus;
  scenarioState: ScenarioState;
  merchant: MerchantEngine | null;
}

export interface ServerDeps { merchant?: MerchantEngine | null }

export function createContext(config: SimConfig, deps: ServerDeps = {}): SimContext {
  return {
    config,
    store: new SimStore(config.dataFile),
    corpus: loadCorpus({ repoRoot: config.repoRoot, source: config.corpusSource }),
    scenarioState: { scenario: config.defaultScenario, overrides: {} },
    merchant: deps.merchant !== undefined ? deps.merchant : createMerchant(config),
  };
}
```

Modify `src/server.ts`: signature `buildServer(overrides: Partial<SimConfig> = {}, deps: ServerDeps = {})`, `createContext(config, deps)`, import `type ServerDeps` from `./context.js`, and register `registerPayRoute(app, ctx);` after `registerIssuanceRoutes(app, ctx);` (import from `./routes/pay.js`).

Modify `test/helpers.ts` `testServer` to forward deps:

```ts
import type { ServerDeps } from "../src/context.js";

export function testServer(over: Partial<SimConfig> = {}, deps: ServerDeps = {}): FastifyInstance {
  return buildServer({ dataFile: null, demoMode: true, merchantMode: "mock", now: () => FIXED_NOW, ...over }, deps);
}
```

- [ ] **Step 4: Run and expect pass**

Run: `cd services/insurer-sim && pnpm test && pnpm typecheck`
Expected: all PASS (10 pay tests). Spike parity check by eye: the challenge HMAC input and `request` key order match `p3p-server-sdk`'s `ChallengeGenerator` (`scheme, amount, currency, resource, availablePaymentMethods`).

- [ ] **Step 5: Commit**

```bash
git add services/insurer-sim
git commit -m "insurer-sim: P3P merchant pay route in mock mode with terms-hash check before any 402"
```

---

### Task S10.4c: Sandbox merchant mode with `p3p-server-sdk`

**Files:**
- Create: `src/merchant/sandbox.ts`, `test/pay-sandbox.test.ts`
- Modify: `src/merchant/index.ts`, `package.json` (deps)

**Interfaces:**
- Consumes: `MerchantEngine`, `MerchantQuote`, `termsResource` (S10.4b); `PineEnv` (S10.1); `p3p-server-sdk` `decidePayment`, `ChargeOptions`, `Amount`.
- Produces: `sandboxServerConfig(pine) -> PineLabsOnlineServerConfig`; `createSandboxMerchant(getConfig) -> MerchantEngine`; `createMerchant` returns a lazily loaded sandbox engine for `merchantMode: "sandbox"`. The engine reuses the proven logic of `services/payments/spike/merchant.mjs`: challenge `resource` carries `terms_hash`, `merchantOrderReference = quote_ref` (so Pine's debit `Idempotency-Key` allows at most one debit per quote), amount = stored premium.

Sandbox behaviour on the wire is that of the SDK: 402 + `WWW-Authenticate`, then 200 + `Payment-Receipt` on a successful debit, 202 with `Retry-After` while Pine reports the debit pending (the client repeats the same request; the debit is idempotent), 403/4xx problem-details for grant failures. Issuance happens only on 200. The live-Pine run belongs to the S07 sandbox smoke and the `--live` demo; the sim side is proven here with Pine stubbed through the SDK's `fetch` injection point (the technique of `local-402-proof.mjs`). Pine's response shapes in the stub are inferred from the SDK parsers, not from Pine docs, and stay UNVERIFIED until the live run.

- [ ] **Step 1: Install the SDKs**

```bash
cd /Users/soumya/Developer/cos-plan-rail
pnpm --filter @coverageos/insurer-sim add p3p-server-sdk@1.3.0
pnpm --filter @coverageos/insurer-sim add -D p3p-client-sdk@1.3.0
```

- [ ] **Step 2: Write the failing tests**

`test/pay-sandbox.test.ts`:

```ts
import { afterAll, describe, expect, it } from "vitest";
import { P3PEnvironment, PaymentGateway, PaymentMethod } from "p3p-server-sdk";
import type { PineLabsOnlineServerConfig } from "p3p-server-sdk";
import { PineLabsOnlineClient, decodeReceipt } from "p3p-client-sdk";
import { createSandboxMerchant } from "../src/merchant/sandbox.js";
import { newQuote, testServer } from "./helpers.js";

const PINE = P3PEnvironment.SANDBOX;
const pineCalls: { path: string; body?: any; headers: Record<string, string> }[] = [];

// Stub for Pine's three endpoints; shapes inferred from the SDK parsers (UNVERIFIED until the live run).
async function fakePine(url: string, init?: RequestInit): Promise<Response> {
  const path = new URL(url).pathname;
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  pineCalls.push({ path, body, headers: Object.fromEntries(new Headers(init?.headers ?? {}).entries()) });
  const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
  if (path === "/api/auth/v1/token") return json({ access_token: "stub-access-token", expires_at: new Date(Date.now() + 3600e3).toISOString() });
  if (path === "/mpp/v1/token") {
    return json({ payment_token: `ptok_${body.challenge_id.slice(3, 15)}`, payment_method: body.payment_method,
      payment_method_reference_id: "otm_stub_mandate", challenge_id: body.challenge_id, payment_amount: body.payment_amount });
  }
  if (path === "/mpp/v1/debit") {
    return json({ status: "SUCCESS", capture_id: "cap_stub_1", order_id: "v1-stub-order-1",
      merchant_order_reference: body.merchant_order_reference, amount: body.payment_amount,
      settled_at: new Date().toISOString(), payment_method: body.payment_method });
  }
  return new Response("{}", { status: 404 });
}
const routedFetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return url.startsWith(PINE) ? fakePine(url, init) : fetch(input, init);
}) as typeof fetch;

const stubConfig = (): PineLabsOnlineServerConfig => ({
  clientId: "placeholder-client-id", clientSecret: "placeholder-client-secret-not-real",
  env: PINE, realm: PINE, paymentGateway: PaymentGateway.PineLabsOnline,
  availablePaymentMethods: [PaymentMethod.OTM], maxRetries: 0, fetch: routedFetch,
});

const app = testServer({ merchantMode: "sandbox" }, { merchant: createSandboxMerchant(stubConfig) });
afterAll(async () => { await app.close(); });

async function listen(): Promise<string> {
  await app.listen({ port: 0, host: "127.0.0.1" });
  const addr = app.server.address();
  if (addr === null || typeof addr === "string") throw new Error("no address");
  return `http://127.0.0.1:${addr.port}`;
}

describe("P3P merchant route (sandbox mode, Pine stubbed)", () => {
  it("full SDK cycle: 402, token, credential, debit, 200 with Payment-Receipt and an issuance", async () => {
    const ft = await newQuote(app);
    const base = await listen();
    const client = PineLabsOnlineClient.create({
      clientId: "placeholder-client-id", clientSecret: "placeholder-client-secret-not-real",
      env: PINE, maxRetries: 0, fetch: routedFetch,
    });
    // "9999999999" is the placeholder mobile from the spike proof; it is never sent anywhere real.
    const ctx = { mobileNumber: "9999999999", paymentMethod: PaymentMethod.OTM };
    const before = pineCalls.length;
    const res = await client.post(`${base}/v1/quotes/${ft.quote_ref}/pay`, { headers: { "X-CoverageOS-Terms-Hash": ft.terms_hash } }, ctx);
    expect(res.status).toBe(200);
    const receipt = decodeReceipt(res.headers.get("payment-receipt")!);
    expect(receipt?.settlement.amount).toBe("52000.00");
    const calls = pineCalls.slice(before);
    expect(calls.map((c) => c.path)).toEqual(["/api/auth/v1/token", "/mpp/v1/token", "/api/auth/v1/token", "/mpp/v1/debit"]);
    const debit = calls.find((c) => c.path === "/mpp/v1/debit")!;
    expect(debit.body.payment_amount.value).toBe(5_200_000);
    expect(debit.headers["idempotency-key"]).toBe(ft.quote_ref);
    const issued = await app.inject({ method: "GET", url: `/v1/quotes/${ft.quote_ref}/issuance` });
    expect(issued.statusCode).toBe(200);
    expect(issued.json().payment_ref).toBe(receipt?.reference);
    expect(issued.json().issuance.premium_paise).toBe(5_200_000);
  });

  it("a wrong terms hash is refused with 409 before any Pine call", async () => {
    const ft = await newQuote(app);
    const before = pineCalls.length;
    const res = await app.inject({ method: "POST", url: `/v1/quotes/${ft.quote_ref}/pay`, headers: { "x-coverageos-terms-hash": "sha256:" + "1".repeat(64) } });
    expect([res.statusCode, res.json().error.code]).toEqual([409, "TERMS_HASH_MISMATCH"]);
    expect(pineCalls.length).toBe(before);
  });
});

describe("sandbox mode without Pine credentials", () => {
  it("answers 503 MERCHANT_NOT_CONFIGURED after the terms check, without loading Pine", async () => {
    const bare = testServer({ merchantMode: "sandbox", pine: { grantexBaseUrl: "https://api.grantex.dev" } });
    const ft = await newQuote(bare);
    const res = await bare.inject({ method: "POST", url: `/v1/quotes/${ft.quote_ref}/pay`, headers: { "x-coverageos-terms-hash": ft.terms_hash } });
    expect([res.statusCode, res.json().error.code]).toEqual([503, "MERCHANT_NOT_CONFIGURED"]);
  });
});
```

- [ ] **Step 3: Run and expect failure**

Run: `cd services/insurer-sim && pnpm test pay-sandbox`
Expected: FAIL with `Cannot find module '../src/merchant/sandbox.js'`.

- [ ] **Step 4: Implement `src/merchant/sandbox.ts`**

```ts
import { Amount, ChargeOptions, P3PEnvironment, PaymentGateway, PaymentMethod, decidePayment } from "p3p-server-sdk";
import type { PineLabsOnlineServerConfig } from "p3p-server-sdk";
import type { PineEnv } from "../config.js";
import { SimError } from "../errors.js";
import { decodeB64Json, termsResource } from "./common.js";
import type { MerchantEngine } from "./types.js";

/** Real Pine UAT config. Grantex enforcement is switched on only when a Grantex key and agent are configured. */
export function sandboxServerConfig(pine: PineEnv): PineLabsOnlineServerConfig {
  if (!pine.clientId || !pine.clientSecret) {
    throw new SimError(503, "MERCHANT_NOT_CONFIGURED", "sandbox merchant mode needs PINE_CLIENT_ID and PINE_CLIENT_SECRET");
  }
  const env = P3PEnvironment.SANDBOX;
  return {
    clientId: pine.clientId,
    clientSecret: pine.clientSecret,
    ...(pine.merchantId ? { merchantId: pine.merchantId } : {}),
    env,
    realm: env,
    paymentGateway: PaymentGateway.PineLabsOnline,
    availablePaymentMethods: [PaymentMethod.OTM],
    ...(pine.grantexApiKey && pine.grantexAgentId ? {
      grantex: {
        enforceGrant: true,
        agentId: `did:grantex:${pine.grantexAgentId}`,
        requiredScopes: ["mpp:payment:initiate"],
        hosted: { apiKey: pine.grantexApiKey, baseUrl: pine.grantexBaseUrl },
      },
    } : {}),
  };
}

export function createSandboxMerchant(getConfig: () => PineLabsOnlineServerConfig): MerchantEngine {
  return {
    mode: "sandbox",
    async decide(q, h) {
      const decision = await decidePayment({
        credentialHeader: h.credential,
        grantexTokenHeader: h.grantexToken,
        config: getConfig(),
        chargeOptions: new ChargeOptions(
          new Amount(q.premium_paise, "INR"),
          termsResource(q),
          "CoverageOS renewal premium",
          q.quote_ref, // merchantOrderReference: debit Idempotency-Key, at most one debit per quote
        ),
      });
      if (decision.action !== "proceed") {
        return { kind: "respond", status: decision.status, headers: decision.headers, body: decision.problemDetails ?? {} };
      }
      const header = decision.receiptHeader;
      if (!header) throw new SimError(502, "MERCHANT_ERROR", "Pine reported success without a Payment-Receipt");
      const receipt = decodeB64Json(header.slice("Payment ".length)) as { reference?: string };
      if (!receipt.reference) throw new SimError(502, "MERCHANT_ERROR", "Payment-Receipt carries no reference");
      return { kind: "paid", receiptHeader: header, paymentRef: receipt.reference };
    },
  };
}
```

Replace `src/merchant/index.ts`:

```ts
import type { SimConfig } from "../config.js";
import { createMockMerchant } from "./mock.js";
import type { MerchantEngine } from "./types.js";

/** null means the mode has no P3P merchant (fallback_checkout: payments calls /issue instead). */
export function createMerchant(config: SimConfig): MerchantEngine | null {
  if (config.merchantMode === "mock") return createMockMerchant(config.mockSecret, config.now);
  if (config.merchantMode === "sandbox") {
    let inner: MerchantEngine | undefined;
    return {
      mode: "sandbox",
      // The SDK is loaded on first use, so mock and fallback modes never import it.
      async decide(q, h) {
        if (!inner) {
          const sdk = await import("./sandbox.js");
          const cfg = sdk.sandboxServerConfig(config.pine); // throws 503 when unconfigured
          inner = sdk.createSandboxMerchant(() => cfg);
        }
        return inner.decide(q, h);
      },
    };
  }
  return null;
}
```

Note: the 503 test builds the config eagerly inside `decide` before any SDK call, and the dynamic import happens first; that is acceptable (loading the module does no I/O). If a stricter "SDK not loaded" guarantee is wanted, check `config.pine.clientId` before the import and throw the same `SimError`.

- [ ] **Step 5: Run and expect pass**

Run: `cd services/insurer-sim && pnpm test && pnpm typecheck`
Expected: all PASS. If `p3p-server-sdk` named imports fail under vitest, mirror the spike (`import { decidePayment } from "p3p-server-sdk"` works there under plain Node); as a last resort use `import sdk from "p3p-server-sdk"` and destructure. Then, from the repo root: `make test && make contracts-check`. Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add services/insurer-sim pnpm-lock.yaml
git commit -m "insurer-sim: sandbox merchant mode via p3p-server-sdk, tested with Pine stubbed"
```

---

## Self-review

**Spec coverage (S10 spec and interfaces sheet):**
- §2 routes: `POST /v1/renewal-quotes`, `POST /v1/proposals`, `GET /v1/proposals/:id/final-terms`, `POST /v1/quotes/:ref/pay`, `GET|PUT /v1/_scenario`, `GET /health` are in S10.1, S10.3b, S10.4b. New `POST /v1/quotes/:ref/issue` and `GET /v1/quotes/:ref/issuance` are in S10.4a. Each has request and response examples. Request bodies are unchanged (`context` is the approved ComparableTerms; Decision 9).
- §3: product-derived fields are rebuilt from the corpus and quote by `productDerivedTerms` (port of the product-derived half of S06's `assemble_comparable_terms`, S10.2); continuity-derived fields are copied from `context`. The echo-ignore test is in S10.3b. Store persisted to `data/insurer_sim.json`: S10.1, with restart tests in S10.3b and S10.4a.
- §4 scenarios and the not-applicable rule: S10.3a and S10.3b; `bonus_reduced_after_claim` is rejected by `PUT`; `docs/demo/scenarios.md` gives basis and citation for each.
- §5 merchant route: terms-hash 409 before any 402 (S10.4b), mock verifier (S10.4b), SDK sandbox (S10.4c), `merchant_mode` mirrors `PINE_MODE`.
- §6 acceptance tests 1 to 6: mapped in the Acceptance map to named tests.
- §7 not built: no underwriting logic, premium calculators or branding.

**Placeholder scan:** no `TBD`/`TODO`. The vector file is S06.1's real output; S10.2 step 6 says what to do when it is not merged (copy from the S06 branch, or stop; never fabricate). The S10.3b request example shows only the `context` fields the sim reads, and says so.

**Type and name consistency:** `Continuity` lives in `types.ts` (S10.1) and is used by `terms.ts`, `validate.ts`, `quotes.ts` and the test helpers (`continuityOf`, `heroContinuity`). `AssemblyInputs` lives in `terms.ts` and mirrors S06's model, but only the vector test uses it. `QuoteRequest.continuity` is set by `parseContinuity` and read by `QuoteService.build`. `HERO`, `heroTerms`, `heroContinuity`, `vector`, `proposalBody`, `renewalBody`, `newQuote`, `payCycle`, `decodeB64Json` live in `test/helpers.ts`; `testServer(over, deps)` is extended in S10.4b. `issueFor(ctx, quote_ref, payment_ref, terms_hash)` matches its callers in S10.4a and S10.4b. `SCENARIOS` and `ScenarioOverrides` keys match across `types.ts`, `validate.ts`, `scenarios.ts` and the docs. `ALREADY_ISSUED` and `TERMS_HASH_MISMATCH` use the same `{presented,current}` details shape in `/issue` and `/pay`.

**Fixes applied inline during review:** the scenario-route test imports its builders from `helpers.ts`; the `addYearMinusDay` leap-day expectation is `2029-02-28`; the vector test now uses S06's real `{name, input, output, terms_hash}` shape, feeding the product half from `input` and the continuity half from `output`.
