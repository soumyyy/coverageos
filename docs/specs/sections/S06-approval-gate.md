# S06: Approval snapshot, contract diff, payment gate

- **Wave:** 1, as part of the **rail slice** with S07 and S10 (revised in R1). Build against `fixtures/api` recommendations; switch to real S05 output in Wave 2.
- **Depends on:** S00. The rail slice needs S07 (payments HTTP API) and S10 (insurer-sim HTTP API), in mock mode at first. Integration needs S05 (`Recommendation`) and S11 (policyholder confirmation evidence).
- **Rail slice exit (M1, 25 Sep):** `python -m app.gate demo --scenario match|room_rent_modified` takes the household A fixture recommendation through approval → consent → mandate → execute. `match` ends `paid` with a receipt (sandbox if the keys exist, otherwise mock); `room_rent_modified` ends `paused_terms_changed` with the diff printed. No UI and no ingestion are needed.
- **Owns:** `services/core/app/gate/**`, `services/core/tests/gate/**`

## 1. Purpose

Make sure money moves **only if the final contract still matches what the user approved**.

Pine Labs enforces the *amount* cap; CoverageOS enforces the *terms*. This is the central safety feature and the Round 2 "ask" to Pine: bind mandates to a terms hash, not only to amount, merchant and expiry.

## 2. Interfaces

```python
# gate/snapshot.py
def build_comparable_terms(rec: Recommendation, candidate_id: str, policy: PolicyRecord, registry: CorpusRegistry) -> ComparableTerms
def create_approval(rec, candidate_id, approved_by_member_token, acknowledged_unknowns, now,
                    policyholder_member_token, policyholder_confirmation: Evidence | None) -> ApprovalSnapshot
    # candidate_id may be any eligible candidate (the user may override the recommendation); raises CandidateNotEligible otherwise
    # raises UnacknowledgedUnknowns if any unknown of the chosen candidate is not in acknowledged_unknowns
    # policyholder rule (R1): if approved_by_member_token != policyholder_member_token, policyholder_confirmation is required:
    #   household_communication evidence from S11 with outcome confirmed and confidence >= 0.8 for this candidate,
    #   or user_input evidence from the in-app "confirmed in person" checkbox; otherwise raises PolicyholderNotConfirmed
    # the evidence id is stored in ApprovalSnapshot.policyholder_confirmation_evidence_id

# gate/diff.py  (pure)
def diff_terms(approved: ComparableTerms, final: ComparableTerms) -> TermDiff

# gate/machine.py
class GateService:
    def start(approval: ApprovalSnapshot) -> GateRecord                  # → consent_pending (calls payments /consents)
    def on_consent(approval_id) -> GateRecord                            # → mandate_pending (calls payments /mandates)
    def on_mandate_active(approval_id) -> GateRecord                     # → ready
    def execute(approval_id) -> GateRecord                               # ready → rechecking → matched → paying → paid → memory_updated
                                                                         #                    ↘ paused_terms_changed
    def reapprove(approval_id, approved_by, acknowledged_unknowns) -> GateRecord   # creates superseding ApprovalSnapshot from last_final_terms
    def cancel(approval_id, reason) -> GateRecord
# gate/clients.py — typed httpx clients for payments (:8100) and insurer-sim (:8200)
# gate/token.py
def issue_gate_token(approval_id, terms_hash, quote_ref, amount_paise, ttl_s=120) -> str   # HMAC-SHA256(GATE_HMAC_SECRET) over canonical json + exp
def verify_gate_token(token) -> dict   # used in tests; TS port lives in services/payments (S07)
```

## 3. ComparableTerms construction

- Built from the chosen candidate: product terms at the candidate's SI, quote premium, and the continuity report.
  - `room_rent` keeps only the band that applies at the SI.
  - `copays` contains mandatory rules only, plus conditional ones (they are hashed too, so adding one is detected).
  - `members[*]` holds the effective co-pay % and the remaining waits from the ContinuityReport.
  - `credits_carried` comes from the report.
  - `period_start` = renewal_date.
- Order-insensitive lists are sorted:
  - `member_tokens`: lexicographic.
  - `copays`: by (trigger, threshold_age, percent).
  - `sublimits`: by (category, basis).
  - `credits_carried`: lexicographic.
  - `members`: by member_token.
- `terms_hash` uses S00 §4. `max_payable_paise = terms.premium_paise`, with **no tolerance**. `expires_at = approved_at + 72h`, and not later than renewal_date + grace.

## 4. Diff rules (`diff_terms`)

Walk both objects field by field, including list elements matched by key: members by token, copays by trigger+threshold, sublimits by category+basis. Each change gets a severity and a direction.

| Path | Material when | Direction rule |
|---|---|---|
| `action`, `insurer_id`, `product_id`, `policy_type`, `member_tokens` | any change | worse |
| `uin` | material **only if** any other material field also changed; otherwise informational (`version_revised` scenario) | neutral |
| `sum_insured_paise`, `cumulative_bonus_paise` | decrease | worse if down, better if up (up = informational) |
| `premium_paise` | increase | worse if up, better if down (down = informational) |
| `gst_included` | change | neutral, informational, but the premium comparison is normalised: if the flag differs, the diff message says so and premium compare uses the stated totals |
| `room_rent` | rank worsens (S05 §5.2 ordering) or `proportionate_deduction` false→true | by rank |
| `copays` | a rule added, or percent increased | worse |
| `deductible_paise` | increase | worse |
| `restoration` | rank worsens | by rank |
| `bonus` | percent_per_year or cap decreases, or `regardless_of_claims` true→false | worse |
| `sublimits` | added, or limit decreased | worse |
| `members[*].copay_percent_effective`, `*_remaining_months` | increase | worse |
| `credits_carried` | any credit removed | worse |
| `period_start` | change | material, worse |

- `TermDiff.matched = not any(change.severity == material)`.
- **Better-only changes** (e.g. premium down with everything else the same) are `matched=True`, with informational notes shown. Exception: if a better change comes **together with** a material worse change, both are shown. The hero scenario shows "premium ₹X lower, but room eligibility downgraded".
- `message` is produced by templates with Indian money formatting, for example:
  - "Room eligibility changed: Any room → Single private A/C room"
  - "Premium: ₹41,830 → ₹38,900 (₹2,930 lower)"

## 5. State machine

```
approved → consent_pending → mandate_pending → ready
ready --execute--> rechecking
rechecking --diff.matched--> matched --issue gate_token, POST payments/execute--> paying
paying --succeeded--> paid --memory.apply_execution--> memory_updated
paying --failed--> payment_failed --execute (retry, same approval, fresh recheck)--> rechecking
rechecking --!matched--> paused_terms_changed
paused_terms_changed --reapprove--> reapproval_required (old) ; new approval → approved → (consent/mandate again if max_payable_paise > old mandate amount, else reuse mandate) → ready
any non-terminal --cancel--> cancelled ;  any non-terminal past expires_at --> expired
```

- **Transitions** live in one table. Illegal transitions raise `IllegalTransition`, and a test covers every illegal pair.
- **Every transition** appends to `GateRecord.history` and emits an audit event (S08). The `gate.paused` event data includes `changes[].path` and severity. Old and new values are included only if they contain no PII (terms never do).
- **Re-check is mandatory on every execute**, including retries. Final terms are never cached across executes.
- **Amount guard:** if `final.terms.premium_paise > approval.max_payable_paise`, the state goes to `paused_terms_changed` even though the diff already flags it. `diff_terms` must not be the only line of defence.
- **Mandate reuse:** a re-approval with a premium ≤ the existing mandate amount reuses the mandate. A higher premium requires a new consent and mandate. That is where "Pine blocks over-cap" becomes visible in the demo.
- **Concurrency:** execute is guarded by a DB row lock or an `in_progress` flag. A second execute while `rechecking` or `paying` → 409.

## 6. Gate token (cross-service enforcement)

- Payload: `{approval_id, terms_hash (final), quote_ref, amount_paise, exp}`.
- Token format: `base64url(canonical_json(payload)) + "." + base64url(HMAC_SHA256(GATE_HMAC_SECRET, canonical_json(payload)))`.
- Issued only in state `matched`.
- The payments service (S07) verifies it and refuses without a valid token, which gives defence in depth.

## 7. Acceptance tests

1. **diff_terms on the scenarios:**
   - `match` → matched, 0 changes.
   - `room_rent_modified` (any_room → single_private_ac, premium −7%) → not matched. Changes are `room_rent` (material, worse) and `premium_paise` (informational, better).
   - `port_underwriting_loading` (premium +18%) → not matched.
   - `version_revised` (UIN only) → matched, with 1 informational change.
2. **Hash stability:** building ComparableTerms twice with list orders shuffled gives the same `terms_hash`.
3. **State machine:** the happy path reaches `memory_updated`; the pause path reaches `paused_terms_changed` without calling payments `/execute` (the mock client asserts no call). Re-approve → a new approval with `supersedes_approval_id` set.
4. **Amount guard:** a fake diff returns matched but the final premium is over max → paused.
5. **Illegal transitions:** e.g. `approved → paying` raises.
6. **Gate token:** a tampered amount → verification fails; an expired token → fails.
7. **Unacknowledged unknowns:** create_approval without acknowledging `TARGET_UNDERWRITING` raises.
9. **Policyholder confirmation:** approved by MEMBER_03 with no confirmation → `PolicyholderNotConfirmed`; with S11 `declined` evidence → raises; with `confirmed` evidence or `user_input` fallback evidence → the snapshot carries the evidence id; approved by MEMBER_01 (the policyholder) → no confirmation needed.
10. **Rail slice CLI:** the `demo` command runs both scenarios end to end against the S07 and S10 mock modes (vitest-free; pytest starts both services as subprocesses).
8. **Retry after payment_failed** calls insurer-sim final terms again (the mock counts calls).

## 8. Do not build

- Partial payments.
- Instalments.
- Refunds (Pine refund endpoints stay unused).
- Automatic re-approval.
- Any path that pays without a fresh re-check.
