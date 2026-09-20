# S00: Contracts, schema freeze, repo skeleton, fixtures

- **Wave:** 0. Blocks everything else.
- **Depends on:** nothing.
- **Owns:**
  - `packages/contracts/**`
  - `services/core/app/contracts/**`
  - `fixtures/**`
  - Root tooling: `package.json`, `pnpm-workspace.yaml`, `Makefile`, `.env.example`, `.gitignore`, `README.md`

## 1. Purpose

Freeze the shared data contracts and repo layout so later sections can be built in parallel without guessing. **Pydantic v2 models in `services/core/app/contracts/` are the single source of truth.** JSON Schema and TS types are generated from them.

## 2. Repo skeleton to create

```
.env.example            .gitignore (data/, private/, .env, node_modules, .venv, .next)   # corpus PDFs ARE committed (S02)
Makefile                # make setup | dev | test | contracts | fmt | e2e
package.json            pnpm-workspace.yaml   (apps/*, services/payments, services/insurer-sim, packages/*)
apps/web/               # empty Next.js app (S09 fills)
services/core/          # uv project: pyproject.toml, app/__init__.py, app/main.py (FastAPI with GET /health)
  app/contracts/        # THIS SECTION
  app/clock.py          # today() honouring DEMO_TODAY
  app/ids.py            # new_id(prefix) → prefixed ULID
  tests/
services/payments/      # Fastify TS skeleton with GET /health
services/insurer-sim/   # Fastify TS skeleton with GET /health
packages/contracts/
  schemas/*.json        # generated
  src/index.ts          # generated types + re-exports
  scripts/generate.ts
fixtures/
  households/household_a.json  household_b.json
  documents/household_a_schedule.pdf (+ .source.json)  household_b_schedule.pdf
  corpus_min/           # 3 tiny fake-but-structurally-valid ProductVersion JSONs for unit tests
  api/                  # example responses for every S08 endpoint (used by S09 mocks)
private/                # gitignored; real policy for private testing
data/                   # gitignored; runtime DBs, logs
```

- **`make contracts`:**
  1. Runs `python -m app.contracts.export` (writes `packages/contracts/schemas/*.json`).
  2. Runs `pnpm --filter contracts generate` (json-schema-to-typescript).
- **CI check:** the generated files must be clean in git after `make contracts`.
- **`make dev`:** runs all four services with a process runner such as `honcho` or `concurrently`.

Pick current stable versions: Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2, Node 22 LTS, pnpm, TypeScript 5, Fastify, Next.js App Router, vitest, pytest.

## 3. Contracts

Shapes are written in pseudo-Pydantic. Field names are binding.

### 3.1 Common (`common.py`)

```python
Paise = int  # >= 0
ISODate = str  # YYYY-MM-DD

class SourceType(StrEnum):
    user_document; official_policy_wording; official_cis; official_prospectus; official_brochure
    regulatory_rule; external_quote; insurer_communication; user_input; agent_inference; simulated_insurer
    household_communication   # R1: S11 voice confirmation from a household member

class ExtractionMethod(StrEnum):
    deterministic_parser; llm_extraction; human_entry; voice_transcript; rule_engine; ocr_llm

class Evidence(BaseModel):
    id: str                      # ev_...
    source_type: SourceType
    document_id: str | None      # doc_... (user doc) or corpus doc id "star-fho:wording"
    page: int | None             # 1-based PDF page index
    clause: str | None
    excerpt: str | None          # masked text for user docs; verbatim for corpus
    excerpt_verified: bool       # excerpt found in page text by deterministic matcher
    rule_id: str | None          # for regulatory_rule / rule_engine
    citation: str | None         # e.g. "IRDAI Products Regs 2024 Sch III 8"
    method: ExtractionMethod
    confidence: float            # 0..1
    captured_at: str             # ISO timestamp

class FactStatus(StrEnum): known; unknown; not_applicable

class Fact(BaseModel, Generic[T]):
    value: T | None
    status: FactStatus
    evidence_ids: list[str] = []
    verified_by_human: bool = False
```

**Rule:** `agent_inference` evidence must never back a Tier A field value. The UI shows it as "inferred".

### 3.2 Product terms (`terms.py`): the canonical schema

`Tier A` = decision-critical. It must be `verified_by_human` before the decision engine uses it. `Tier B` = display only.

```python
class RoomRentKind(StrEnum):
    no_limit; any_room; single_private_ac; twin_sharing; general_ward; per_day_amount; percent_of_si

class RoomRentBand(BaseModel):
    si_min_paise: Paise; si_max_paise: Paise | None   # band is [min, max); None = unbounded
    kind: RoomRentKind
    per_day_limit_paise: Paise | None
    percent_of_si: float | None
    icu_percent_of_si: float | None

class RoomRentRule(BaseModel):                       # Tier A
    bands: list[RoomRentBand]                        # one band with si_min 0 & max None if flat
    proportionate_deduction: bool

class CopayTrigger(StrEnum):
    always; entry_age_gte; age_gte; outside_network; zone_mismatch; room_category; late_intimation; optional_opted

class CopayRule(BaseModel):                          # Tier A (list)
    percent: float
    trigger: CopayTrigger
    threshold_age: int | None
    mandatory: bool                                  # False = only if opted
    description: str

class DeductibleKind(StrEnum): none; aggregate; per_claim; daily
class DeductibleOption(BaseModel):
    kind: DeductibleKind; amounts_paise: list[Paise]; mandatory: bool

class RestorationTrigger(StrEnum): partial_or_full_exhaustion; full_exhaustion; from_second_claim; first_claim
class RestorationRule(BaseModel):                    # Tier A
    available: bool
    times: int | None                                # None = unlimited
    percent_of_base_si: float
    trigger: RestorationTrigger | None
    same_illness_allowed: bool | None

class BonusKind(StrEnum): cumulative_bonus; loyalty_bonus; multiplier; carry_forward; none
class BonusRule(BaseModel):                          # Tier A
    kind: BonusKind
    percent_per_year: float | None
    cap_percent: float | None
    regardless_of_claims: bool
    reduction_after_claim_percent: float | None

class SublimitCategory(StrEnum): cataract; modern_treatment; joint_replacement; other
class Sublimit(BaseModel):                           # Tier A (list)
    category: SublimitCategory
    limit_paise: Paise | None; percent_of_si: float | None
    basis: Literal["per_eye","per_claim","per_policy_year"]
    si_min_paise: Paise | None; si_max_paise: Paise | None
    description: str

class PolicyType(StrEnum): individual; floater

class PolicyTerms(BaseModel):
    # Tier A (each wrapped in Fact[...])
    policy_types: Fact[list[PolicyType]]
    room_rent: Fact[RoomRentRule]
    copays: Fact[list[CopayRule]]
    deductible_options: Fact[list[DeductibleOption]]
    initial_waiting_days: Fact[int]
    ped_waiting_months: Fact[int]
    specific_waiting_months: Fact[int]
    restoration: Fact[RestorationRule]
    bonus: Fact[BonusRule]
    sublimits: Fact[list[Sublimit]]
    pre_hospitalisation_days: Fact[int]
    post_hospitalisation_days: Fact[int]
    consumables_covered: Fact[bool]
    zone_of_city: Fact[dict[str, str]]               # {"mumbai": "Zone A"}
    # Tier B (display only)
    day_care_covered: Fact[bool]
    domiciliary_covered: Fact[bool]
    major_exclusions: Fact[list[str]]
    migration_clause: Fact[str]
    portability_clause: Fact[str]
    optional_covers: Fact[list[str]]
    network_note: Fact[str]
```

`TIER_A_FIELDS: tuple[str, ...]` lists the 14 Tier A names above. The decision engine imports it.

### 3.3 Corpus (`corpus.py`)

```python
class DocumentKind(StrEnum): wording; cis; prospectus; brochure
class ProductStatus(StrEnum): on_offer; withdrawn; unknown

class CorpusDocument(BaseModel):
    doc_id: str              # "star-fho:wording"
    kind: DocumentKind
    url: str
    path: str                # corpus/products/star-fho/docs/wording.pdf
    sha256: str
    pages: int
    fetched_at: str
    uin_in_pdf: str | None

class ProductVersion(BaseModel):
    product_id: str          # "star-fho"  (unique per UIN)
    product_family_id: str   # curated lineage, e.g. "star-fho"
    insurer_id: str          # "star-health"
    insurer_name: str
    product_name: str
    uin: str
    version_label: str | None
    effective_from: ISODate | None
    status: ProductStatus
    documents: list[CorpusDocument]
    terms: PolicyTerms
    tier_a_verified: bool
    verified_by: str | None; verified_at: str | None

class QuoteMember(BaseModel): member_token: str; relationship: str; age: int
class QuoteSnapshot(BaseModel):
    quote_id: str; product_id: str; uin: str; persona_id: str
    policy_type: PolicyType; members: list[QuoteMember]
    city: str; zone: str | None
    sum_insured_paise: Paise; deductible_paise: Paise | None; opted_covers: list[str]
    premium_paise: Paise; gst_included: bool
    captured_at: str; source: Literal["official_insurer_quote"]; source_url: str
    screenshot_path: str; valid_until: ISODate | None; captured_by: str

class NetworkHospital(BaseModel):
    insurer_id: str; hospital_name: str; pincode: str; cashless: bool
    source_url: str; captured_at: str
```

### 3.4 User documents and privacy (`privacy.py`)

```python
class PiiCategory(StrEnum):
    person_name; phone; email; policy_number; address; pan; aadhaar; bank_account; ifsc; dob; signature; other_identifier
class RetainedCategory(StrEnum):
    age; relationship; sex; city; sum_insured; premium; policy_dates; declared_condition_category; claims_metadata; tenure

class PageText(BaseModel): page: int; text: str; ocr: bool
class RedactionItem(BaseModel): category: PiiCategory; count: int; action: Literal["tokenised","redacted","generalised"]
class RedactionReport(BaseModel):
    document_id: str
    detected: list[RedactionItem]
    retained: list[RetainedCategory]
    residual_scan_passed: bool
    low_confidence_spans: int

class MaskedDocument(BaseModel):
    document_id: str; household_id: str
    doc_type: Literal["policy_schedule","renewal_notice","policy_document","unknown"]
    pages: list[PageText]          # masked text only
    tokens: list[str]
    report: RedactionReport
```

### 3.5 Schedule and memory (`memory.py`)

```python
class Relationship(StrEnum): self_; spouse; father; mother; son; daughter; father_in_law; mother_in_law; other
class MoveType(StrEnum): fresh; renewal; migration; portability; si_enhancement

class ScheduleMember(BaseModel):
    member_token: str; relationship: Fact[Relationship]; age: Fact[int]; sex: Fact[str] | None
    entry_age: Fact[int]; member_since: Fact[ISODate]
    declared_conditions: Fact[list[str]]      # category labels only, e.g. "hypertension"

class ClaimRecord(BaseModel):
    member_token: str; date: ISODate; amount_paise: Paise; status: Literal["settled","rejected","pending"]
    evidence_ids: list[str]

class PreviousPolicy(BaseModel):
    insurer_name: str; product_name: str | None; uin: str | None
    period_start: ISODate; period_end: ISODate; sum_insured_paise: Paise | None; move_type: MoveType
    evidence_ids: list[str]

class PolicySchedule(BaseModel):
    document_id: str; policy_token: str
    insurer_name: Fact[str]; product_name: Fact[str]; uin: Fact[str]
    policy_type: Fact[PolicyType]
    sum_insured_paise: Fact[Paise]; cumulative_bonus_paise: Fact[Paise]
    premium_paise: Fact[Paise]; premium_gst_included: Fact[bool]
    period_start: Fact[ISODate]; period_end: Fact[ISODate]
    first_enrolled: Fact[ISODate]
    city: Fact[str]; zone: Fact[str]
    members: list[ScheduleMember]
    opted_covers: Fact[list[str]]; deductible_paise: Fact[Paise]; voluntary_copay_percent: Fact[float]
    previous_policies: list[PreviousPolicy]; claims: list[ClaimRecord]
    needs_confirmation: list[str]            # field paths with confidence < 0.85 or unknown

class HardConstraintKind(StrEnum):
    max_annual_premium; min_sum_insured; no_room_rent_cap; no_mandatory_copay_for_age_gte; preferred_hospital_cashless
class HardConstraint(BaseModel):
    id: str; kind: HardConstraintKind; params: dict   # {"amount_paise":..} {"age":60} {"hospital_name":..,"pincode":..}
class Preferences(BaseModel):
    port_min_saving_percent: float = 15.0
    port_min_saving_paise: Paise = 500_000
    prefer_lower_premium: bool = True

class HouseholdMember(BaseModel):
    member_token: str; relationship_to_manager: Relationship; age: int
    is_policyholder: bool; is_manager: bool; is_insured: bool
class Household(BaseModel):
    household_id: str; city: str; persona_id: str | None   # links to corpus/quotes/<persona_id>/
    members: list[HouseholdMember]
    constraints: list[HardConstraint]; preferences: Preferences

class MatchStatus(StrEnum): exact; family_version_mismatch; unmatched
class SiTranche(BaseModel):
    amount_paise: Paise; since: ISODate; source: MoveType
class InsurerSpell(BaseModel):
    insurer_name: str; product_uin: str | None; start: ISODate; end: ISODate | None; move_type: MoveType
class MemberContinuityLedger(BaseModel):
    member_token: str; continuous_since: ISODate
    tranches: list[SiTranche]; spells: list[InsurerSpell]
    declared_conditions: list[str]; claims: list[ClaimRecord]
    evidence_ids: list[str]

class PolicyRecord(BaseModel):
    policy_id: str; household_id: str; version: int
    product_id: str | None; match_status: MatchStatus
    schedule: PolicySchedule
    resolved_terms: PolicyTerms                # corpus terms with schedule options applied
    ledgers: list[MemberContinuityLedger]
    renewal_date: ISODate
    status: Literal["active","superseded","expired"]
```

### 3.6 Continuity (`continuity.py`)

```python
class Action(StrEnum): renew; si_change; migrate; port
class CreditType(StrEnum): ped_waiting; specific_waiting; initial_waiting; moratorium; bonus; sum_insured
class WindowStatus(StrEnum): not_applicable; before_window; open; late_insurer_discretion; closed
class RiskLevel(StrEnum): low; medium; high

class WaitState(BaseModel):
    required_months: int; served_months: int; remaining_months: int
class TrancheState(BaseModel):
    amount_paise: Paise; since: ISODate
    moratorium_months_served: int; moratorium_complete: bool
    ped_wait: WaitState; specific_wait: WaitState
class MemberContinuity(BaseModel):
    member_token: str; continuous_months: int; tranches: list[TrancheState]
class Reset(BaseModel):
    credit: CreditType; member_token: str; portion_paise: Paise | None; reason: str; rule_id: str
class Unknown(BaseModel):
    code: str                     # TARGET_UNDERWRITING | BONUS_TRANSFER_TERMS | QUOTE_MISSING | FIELD_UNVERIFIED:<field> | ...
    description: str; rule_id: str | None; resolvable_by: Literal["insurer_call","user_input","document","none"]
    member_token: str | None      # set when the unknown concerns one member
class RuleTrace(BaseModel):
    rule_id: str; citation: str; inputs: dict; output: dict

class ContinuityReport(BaseModel):
    action: Action; target_product_id: str | None; target_sum_insured_paise: Paise
    as_of: ISODate; renewal_date: ISODate; days_to_renewal: int
    portability_window: WindowStatus
    members: list[MemberContinuity]            # state AFTER the action
    credits_carried: list[CreditType]
    resets: list[Reset]; unknowns: list[Unknown]
    risk_level: RiskLevel
    trace: list[RuleTrace]
```

### 3.7 Decision (`decision.py`)

```python
class ConstraintResult(StrEnum): pass_; fail; unknown
class Comparison(StrEnum): better; worse; same; unknown
class Dimension(StrEnum):
    premium; effective_sum_insured; room_rent; copay; deductible; ped_waiting_remaining; specific_waiting_remaining
    restoration; bonus; sublimits; pre_post_hospitalisation; preferred_hospital_network; continuity_risk

class DimensionDiff(BaseModel):
    dimension: Dimension; result: Comparison; material: bool
    current_display: str; candidate_display: str; delta_display: str | None
    member_token: str | None; evidence_ids: list[str]
class ConstraintEval(BaseModel):
    constraint_id: str; result: ConstraintResult; detail: str; evidence_ids: list[str]

class Candidate(BaseModel):
    candidate_id: str; action: Action; product_id: str; sum_insured_paise: Paise
    quote_id: str | None; premium_paise: Paise | None
    eligible: bool; ineligible_reasons: list[str]
    constraints: list[ConstraintEval]; diffs: list[DimensionDiff]
    continuity: ContinuityReport
    fixes_material_issues: list[str]; introduces_material_issues: list[str]
    qualifies: bool
    verdict_reasons: list[ReasonItem] = []   # R1: why this option was or wasn't recommended, each with evidence (S05 §6.1)

class Confidence(StrEnum): high; medium; low
class ReasonItem(BaseModel): code: str; text: str; evidence_ids: list[str]

class Recommendation(BaseModel):
    recommendation_id: str; policy_id: str; household_id: str
    action: Action; chosen_candidate_id: str
    current_issues: list[ReasonItem]
    reasons: list[ReasonItem]; counter_risks: list[ReasonItem]
    unknowns: list[Unknown]; confidence: Confidence
    candidates: list[Candidate]
    decision_trace: list[RuleTrace]
    explanation: str | None; explanation_source: Literal["llm","template"] | None
    created_at: str; inputs_hash: str          # sha256 of canonical inputs for reproducibility
```

The user-facing label maps `si_change` and `migrate` to "MODIFY / MIGRATE".

### 3.8 Approval, gate, payment (`gate.py`)

```python
class MemberTerms(BaseModel):
    member_token: str; copay_percent_effective: float
    ped_waiting_remaining_months: int; specific_waiting_remaining_months: int

class ComparableTerms(BaseModel):          # exactly what is hashed & diffed
    action: Action; insurer_id: str; product_id: str; uin: str
    policy_type: PolicyType; member_tokens: list[str]
    sum_insured_paise: Paise; cumulative_bonus_paise: Paise
    premium_paise: Paise; gst_included: bool
    room_rent: RoomRentRule; copays: list[CopayRule]; deductible_paise: Paise
    restoration: RestorationRule; bonus: BonusRule; sublimits: list[Sublimit]
    members: list[MemberTerms]
    credits_carried: list[CreditType]
    period_start: ISODate

class ApprovalSnapshot(BaseModel):
    approval_id: str; recommendation_id: str; candidate_id: str; household_id: str
    terms: ComparableTerms; terms_hash: str
    acknowledged_unknowns: list[str]
    max_payable_paise: Paise                # == terms.premium_paise (no tolerance)
    approved_by_member_token: str; approved_at: str; expires_at: str
    supersedes_approval_id: str | None
    policyholder_confirmation_evidence_id: str | None = None   # R1: S11 voice or user_input evidence (S06 policyholder rule)

class FinalTerms(BaseModel):
    quote_ref: str; terms: ComparableTerms; terms_hash: str
    underwriting_note: str | None; pay_url: str
    source_type: Literal["simulated_insurer"]; fetched_at: str

class Severity(StrEnum): material; informational
class Direction(StrEnum): worse; better; neutral
class TermChange(BaseModel):
    path: str; approved: Any; final: Any; severity: Severity; direction: Direction; message: str
class TermDiff(BaseModel):
    matched: bool                             # True iff no material changes
    changes: list[TermChange]

class GateState(StrEnum):
    approved; consent_pending; mandate_pending; ready; rechecking; matched; paused_terms_changed
    paying; paid; payment_failed; memory_updated; reapproval_required; cancelled; expired

class Receipt(BaseModel):
    payment_id: str; pine_order_id: str | None; amount_paise: Paise; status: Literal["succeeded","pending","failed"]
    p3p_receipt: str | None; mode: Literal["sandbox","mock","fallback_checkout"]; created_at: str
    checkout_url: str | None = None   # tier-3 fallback: Pine hosted checkout link while status is "pending"
    failure_code: str | None = None   # surfaced merchant or Pine error code when status is "failed"

class GateRecord(BaseModel):
    approval: ApprovalSnapshot; state: GateState
    consent_id: str | None; mandate_id: str | None
    last_final_terms: FinalTerms | None; last_diff: TermDiff | None
    receipt: Receipt | None; history: list[dict]   # {from,to,at,reason}
```

### 3.9 Audit, jobs, verification (`audit.py`, `verification.py`)

```python
class Actor(StrEnum): user; agent; system; insurer_sim; pine; gnani
class AuditEvent(BaseModel):
    seq: int; audit_id: str; household_id: str; at: str; actor: Actor
    type: str          # dotted, from AUDIT_EVENT_TYPES
    summary: str       # PII-free human text
    data: dict         # PII-free
    prev_hash: str; hash: str

AUDIT_EVENT_TYPES = [
 "document.uploaded","privacy.masked","privacy.residual_scan_failed","extraction.schedule_extracted",
 "extraction.fields_flagged","corpus.product_matched","memory.policy_created","memory.fields_confirmed",
 "continuity.evaluated","decision.candidates_screened","decision.recommended","explanation.generated",
 "verification.requested","verification.completed","approval.created","consent.granted","mandate.active",
 "gate.recheck_started","gate.matched","gate.paused","approval.superseded","payment.initiated",
 "payment.succeeded","payment.failed","memory.updated","gate.cancelled"]

class JobStatus(StrEnum): queued; running; succeeded; failed
class Job(BaseModel): job_id: str; kind: str; status: JobStatus; result_ref: str | None; error: dict | None

class VerificationTask(BaseModel):   # R1: a household voice confirmation (S11), not an insurer call
    verification_id: str; household_id: str
    purpose: Literal["household_confirmation","pause_notice"]
    callee_member_token: str
    recommendation_id: str | None; candidate_id: str | None; approval_id: str | None
    language: Literal["hi-IN","en-IN"]
    channel: Literal["gnani_outbound_call","gnani_browser_session","fake"]
    script: str                       # exactly what was spoken; tokens and relationship labels only
    status: Literal["pending","calling","completed","failed"]
    outcome: Literal["confirmed","declined","unclear","no_answer"] | None
    confidence: float | None          # 0..1
    evidence_id: str | None; transcript_ref: str | None; simulated_counterparty: bool
```

## 4. Canonical hashing (`hashing.py`)

- `canonical_json(model)`: `model.model_dump(mode="json")`, then recursively drop object keys whose value is null, sort keys, keep list order, render integral floats as integers (`20.0` → `20`), and reject non-integral floats with |x| < 1e-4 or ≥ 1e16 (their exponent formatting differs between Python and JS). Serialise with `separators=(",", ":")` and `ensure_ascii=False`. Contract floats (percentages) must therefore have at most 4 decimals.
- `terms_hash(terms: ComparableTerms) = "sha256:" + sha256(canonical_json(terms))`.
- TS port in `packages/contracts/src/hash.ts` must produce **byte-identical** output, because insurer-sim computes the same hash. Required test: a shared fixture `fixtures/hash_vectors.json` of at least 5 cases, run by both pytest and vitest.
- Lists whose order has no meaning (`member_tokens`, `copays`, `sublimits`, `credits_carried`) are **sorted by the producer before hashing**. The sort keys are documented in the code.

## 5. Generated artefacts

- `packages/contracts/schemas/all.json`: one JSON Schema with shared `$defs` for every top-level model (pydantic `models_json_schema`), so TS generation has no duplicate types.
- `packages/contracts/src/types.ts` (generated), `hash.ts` (hand-written, tested), and `index.ts`.

## 6. Fixtures (synthetic; never real people)

### Household A: `fixtures/households/household_a.json` and `fixtures/documents/household_a_schedule.pdf`

**Raw PII** lives only in `.source.json` and the PDF, which feed privacy tests:
- Names: "Rajesh Kumar Iyer" (father), "Meena Rajesh Iyer" (mother), "Ananya Iyer" (daughter).
- Contact: phone `98XXXXXXXX` style (a synthetic valid pattern), email `ananya.iyer.test@example.com`.
- Address: "Flat 1204, Sunshine Heights, Andheri West, Mumbai 400058".
- IDs: a PAN of valid format and a Verhoeff-valid Aadhaar, both synthetic.
- Policy number and intermediary code; Mumbai pincode.

**Policy terms:**
- Star Family Health Optima, UIN SHAHLIP26046V092526, floater, SI ₹5,00,000.
- Loyalty bonus as per the verified rule.
- Period 2025-11-01 to 2026-10-31; first enrolled 2019-11-01.
- Premium: synthetic ₹36,500 until the real quote is captured. This is noted in `fixtures/households/README.md`, not in the JSON, because models forbid extra keys.

**Members:**
- Ages below are at policy period start (2025-11-01). Household JSON carries current ages at `DEMO_TODAY` (64 / 62 / 29).
- Father: age 63, entry age 57.
- Mother: age 61, entry age 55, declared hypertension.
- Daughter: age 28, entry age 22.

**No claims.** `DEMO_TODAY=2026-09-25`.

**Constraints:**
- `min_sum_insured` 10L.
- `preferred_hospital_cashless` (hospital TBD by the human network-capture task).
- `max_annual_premium` (set after quotes are captured).
- `no_room_rent_cap` as a hard constraint (the user can toggle it in the UI).

**PDF layout:** a realistic one- or two-page schedule with a label/value table, member table and footer carrying intermediary details. It is generated by `fixtures/scripts/make_schedule_pdf.py` (reportlab) so layouts can vary. It also produces a **scanned-image variant** (rasterised PNG) for the OCR path.

### Household B: `fixtures/households/household_b.json`

- Care (base plan) floater, 5L SI, NCB 20%.
- Two members aged 45 and 42.
- One claim settled 2026-09-10, after the renewal notice dated 2026-08-20.
- A renewal notice PDF is included.

### Other fixtures

- `fixtures/corpus_min/`: 3 minimal `ProductVersion` JSONs for unit tests:
  - `test-legacy` (room cap, 20% co-pay for entry age 61+)
  - `test-flagship` (same insurer, any room)
  - `test-other` (different insurer, no limit)
  - All are `tier_a_verified: true`, with obviously fake UINs such as `TSTHLIP00001V012526`.
- `fixtures/api/*.json`: one example payload per S08 endpoint, valid against the schemas (S09 mocks these).

## 7. Acceptance tests

1. `make setup && make test` passes on a clean clone (macOS). The health endpoints return 200.
2. `make contracts` produces no git diff on a second run.
3. Every model round-trips JSON → model → JSON unchanged (a parametrised pytest over all fixtures).
4. Hash vectors match in Python and TS.
5. Every `fixtures/api/*.json` validates against its schema.
6. `grep` finds no fixture raw PII string outside `fixtures/documents/*.source.json` and the PDFs.

## 8. Do not build

- Business logic.
- DB tables (S08).
- UI.
- Pine or LLM clients.
