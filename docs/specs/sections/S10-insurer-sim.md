# S10: Insurer-sim (simulated insurer and P3P merchant)

- **Wave:** 1, **rail slice** with S06 and S07 (revised in R1). The minimal P3P merchant route is needed by the S07 spike in Wave 0.
- **Products:** the 4 core products only (master spec §7). Until S02 has verified terms, load `fixtures/corpus_min` and fixture quotes.
- **Depends on:** S00 (TS types, `hash.ts`) and read access to `corpus/products/*/terms.verified.json` + `corpus/quotes/**`. Coordinate with the S07 spike for the P3P server SDK.
- **Owns:** `services/insurer-sim/**`, `docs/demo/scenarios.md`

## 1. Purpose

No Indian insurer exposes a renewal, proposal or bind API. insurer-sim plays **the insurer's side, honestly labelled "Simulated insurer"**:
1. Return the **final terms** for a renewal or proposal.
2. Apply **realistic, documented scenario mutations**.
3. Act as the **P3P merchant** that takes payment in the Pine sandbox and issues a simulated policy confirmation.

Final terms are always **derived from verified corpus terms and captured quotes**, never hand-typed separately, so the approved and final terms differ only by the scenario mutation.

## 2. HTTP API (Fastify :8200)

| Method and path | Request | Response |
|---|---|---|
| `POST /v1/renewal-quotes` | `{policy_token, product_id, sum_insured_paise, member_tokens, persona_id, period_start, context}` | `FinalTerms` |
| `POST /v1/proposals` | `{action: migrate/port/si_change, product_id, sum_insured_paise, member_tokens, persona_id, period_start, context}` | `{proposal_id}` |
| `GET /v1/proposals/:id/final-terms` | — | `FinalTerms` (with `underwriting_note` when relevant) |
| `POST /v1/quotes/:quote_ref/pay` | P3P-protected; header `X-CoverageOS-Terms-Hash` | 402 challenge → (credential) 200 `{issuance: {simulated_policy_ref, period_start, period_end, product_id, uin, sum_insured_paise, premium_paise}, Payment-Receipt header}` or 409 `TERMS_HASH_MISMATCH` |
| `GET /v1/_scenario` / `PUT /v1/_scenario` | `{scenario, overrides?}` | current scenario. **Operator control, only when `DEMO_MODE=1`.** |
| `GET /health` | — | `{ok, scenario, merchant_mode}` |

`context` is the ComparableTerms core expects. The sim treats its fields in two groups:
- **Product-derived fields** (`insurer_id`, `product_id`, `uin`, `policy_type`, `sum_insured_paise`, `premium_paise`, `gst_included`, `room_rent`, `copays`, `deductible_paise`, `restoration`, `bonus`, `sublimits`, `period_start`): the sim **must not echo these**. It rebuilds them independently from the corpus and quotes (§3).
- **Continuity-derived fields** (`member_tokens`, `members[*]`, `credits_carried`, `cumulative_bonus_paise`): accepted from `context`, since a real insurer would read them from its own records or the IIB portability data. Scenarios may mutate them.

## 3. Building final terms

1. Load the product's verified terms and the quote for `(product_id, persona_id, sum_insured_paise)`.
2. Build the product-derived fields with the **same builder logic as core S06 §3** (band selection at SI, co-pay filtering, list sorting), ported to TS in `src/terms.ts`. Merge in the continuity-derived fields from `context`. Test against shared vectors `fixtures/comparable_terms_vectors.json` produced by S06: with scenario `match`, the hash must be identical to core's.
3. Apply the scenario mutation (§4).
4. Compute the `terms_hash` and store the quote under `quote_ref` in memory (a Map, persisted to `data/insurer_sim.json` for restarts).
5. Set `source_type: "simulated_insurer"` and `pay_url`.

## 4. Scenarios

Document each one in `docs/demo/scenarios.md` with its real-world basis and citation.

| Scenario | Applies when | Mutation | Basis |
|---|---|---|---|
| `match` | always | none | — |
| `room_rent_modified` | action ∈ {migrate, port}, and target product has an optional Room Rent Modification cover | `room_rent` → band `single_private_ac`; `premium_paise` × (1 − discount), where discount comes from the verified optional-cover evidence or defaults to 5% flagged "illustrative" | Super Star PW p.31 (optional Room Rent Modification) |
| `port_underwriting_loading` | action = port | `premium_paise` × 1.18; `underwriting_note` = "Accepted with 18% loading for MEMBER_02 (declared condition)". The 18% is **illustrative** and labelled so. | REG 2024 Sch III 10.2 (port subject to underwriting) |
| `version_revised` | any | `uin` → the same prefix with the version incremented (e.g. V02→V03); nothing else changes | Insurers file revised versions (corpus shows V09, V10) |

- If a scenario doesn't apply to the action, return `match` terms and a `scenario_not_applicable` note. Never fake a mutation.
- `bonus_reduced_after_claim` was cut in R1 (it needed household B on Care base). Do not build it.

## 5. P3P merchant route

- Use Pine's P3P server SDK (npm `p3p-server-sdk` or the current name per the S07 spike).
- Amount = the stored quote premium.
- Verify `X-CoverageOS-Terms-Hash` equals the stored quote hash **before** issuing the 402 challenge; on mismatch return 409.
- On success, return a simulated issuance and forward the Pine `Payment-Receipt`.
- `merchant_mode` mirrors `PINE_MODE`. In mock mode, emulate the 402 → credential → 200 cycle with a local verifier matching the S07 mock.

## 6. Acceptance tests (vitest)

1. **Scenario `match`:** `terms_hash` equals core's for the shared vector, byte for byte.
2. Each scenario mutation produces exactly the documented field changes. A snapshot test on the diff against `match`.
3. `room_rent_modified` requested for a renew → `match` terms plus the `scenario_not_applicable` note.
4. Pay with a wrong terms hash → 409, no 402 issued.
5. The mock-mode P3P cycle completes and returns a receipt.
6. `PUT /v1/_scenario` returns 404 when `DEMO_MODE` is unset.

## 7. Do not build

- Underwriting logic.
- Premium calculators.
- Real policy documents: a simulated issuance JSON is enough.
- Anything that looks like a real insurer's branding. The UI chip reads "Simulated insurer (for demo)".
