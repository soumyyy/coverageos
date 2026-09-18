# S09: Web app (the 10 demo scenes)

- **Wave:** 1, against the mock API (`fixtures/api/*` via MSW). Integration in Wave 2.
- **Depends on:** S00 (TS types). Integration needs S08.
- **Owns:** `apps/web/**`

## 1. Purpose

A calm, trustworthy "case file" UI that walks a jury through the flow in about 4 minutes. **It is not a chatbot.** Every fact can be clicked through to its evidence.

A live audit timeline runs alongside, and anything simulated is labelled.

## 2. Stack and rules

- Next.js (App Router), TypeScript, Tailwind and shadcn/ui.
- TanStack Query for API calls, and native `EventSource` for SSE.
- **MSW** mocks are enabled with `NEXT_PUBLIC_API_MOCK=1` and serve `fixtures/api/*`.
- **Money:** always received in paise and formatted in Indian grouping with one helper: `formatINR(paise)` → `₹5,00,000`, or a compact `₹5 L` variant.
- Member tokens display as relationships ("Father", "Mother", "Ananya"). A name is only revealed through `GET /identity/...` when `ALLOW_REVEAL=1`; otherwise the relationship label is shown.
- **Accessibility:** keyboard navigation through the scenes and WCAG AA contrast.
- **Aesthetic:** use the `frontend-design` skill when building. Aim for an "insurance operator's case file": restrained, document-like, with evidence chips. No gradients-as-decoration and no emoji.

## 3. Layout

```
┌───────────────────────────────────────────────┬──────────────────────┐
│ Scene header (1–10 stepper)                   │ Audit timeline (SSE) │
│                                               │  14:03 policy uploaded│
│ Scene body                                    │  14:03 PII masked     │
│                                               │  …  chain ✓           │
│                                               │                      │
│ [Evidence drawer slides over from right]      │                      │
└───────────────────────────────────────────────┴──────────────────────┘
```

## 4. Scenes

Routes live under `/case/[householdId]/…`.

| # | Route | Shows | Actions / API |
|---|---|---|---|
| 1 | `upload` | Drop zone (PDF/image) plus "Use demo household A" | `POST /documents` → subscribe to job SSE; progress list animates from events |
| 2 | `privacy` | "Detected and protected" (category counts) vs "Retained for analysis"; side-by-side masked page text with token highlights | `GET /documents/:id/privacy-report`, `/masked` |
| 3 | `reconstruct` | Insurer, product, UIN, **match status badge** (exact / version mismatch warning), wording source with doc link; "N fields need your confirmation" form | `GET /policies/:id`, `POST /policies/:id/confirmations` |
| 4 | `audit` | Current cover strengths and weaknesses (material issues with evidence chips); **Continuity card**: coverage since, months served, moratorium ✓, PED/specific waits per member; renewal countdown; household constraints editor | `GET /households/:id/memory`, `PUT constraints` |
| 5 | `compare` | **The current policy and its 3 alternatives, side by side** (R1): "5 options checked → N eligible → K qualifying". Every option card has a **"Why this" / "Why not this"** list from `Candidate.verdict_reasons`, each item with its evidence chip. For each candidate: **Improves / Worsens / Unknown** lists, hard-constraint pass/fail row, **What survives / What resets / What's uncertain** (from ContinuityReport), price impact. Ineligible products collapse with reasons. **No scores.** Eligible non-recommended candidates have a "Choose this instead" action. It leads to scene 7 with a banner, "You are choosing differently from the recommendation", listing that candidate's material issues and unknowns. The human decides; the gate still applies. | `POST /policies/:id/analysis` (job) → `GET /recommendations/:id` |
| 6 | `decide` | Big action label (RENEW / MODIFY-MIGRATE / PORT), reasons with evidence, main downside, confidence, unknowns. Explanation text with an "LLM" or "Template" source note. "Why?" opens the decision trace, where each rule shows its citation. | `GET /recommendations/:id` |
| 7 | `approve` | Summary of exactly the ComparableTerms to be approved (human-readable) + terms-hash fingerprint (first 8 chars); checkboxes to acknowledge each unknown; approver select (household manager). **Policyholder confirmation panel** (S11, R1): "Confirm with Father (voice)" button → live call status → the script that was spoken and his answer lines → outcome chip (Confirmed / Declined / Unclear) with a "Simulated policyholder" chip. Fallback checkbox: "I confirmed this with the policyholder in person." "Approve and authorise up to ₹X" is enabled only when the policyholder has confirmed (or the approver is the policyholder). | `POST /verifications`, `GET /verifications/:id`, `POST /recommendations/:id/approvals` → shows Grantex consent link, then the OTM QR/deep link and polls `GET /approvals/:id` until `ready` |
| 8 | `gate` | "Checking final contract with insurer…" (Simulated insurer chip). **MATCH:** green, proceed. **PAUSED:** a large panel: *"Payment paused. You approved: X. Final policy: Y. This materially changes the decision. Fresh approval required."* Change list with severity; buttons: Re-approve with new terms / Cancel | `POST /approvals/:id/execute` (job SSE) → `GET /approvals/:id`; `reapprove`, `cancel` |
| 9 | `pay` | Pine payment progress → receipt card (amount, Pine order id, receipt signature excerpt, mode chip: Sandbox / Simulated / Checkout fallback) | from GateRecord |
| 10 | `memory` | Updated Insurance Memory: new policy version, tranches timeline per member (visual: base since 2019 + enhanced since 2026), next renewal date + "portability window opens on …", evidence archived count; audit chain verified ✓ | `GET /households/:id/memory`, `/audit` |

**Evidence drawer** (global): opens from any evidence chip.
- **Corpus evidence:** page PNG, highlighted excerpt text, clause, "verified by human" badge, source URL.
- **User doc evidence:** masked page text with the excerpt highlighted.
- **Rule evidence:** rule id, citation, description.
- **Voice evidence** (S11): channel, call time, language, callee relationship, the script spoken, the masked answer lines, the outcome, and the "Simulated policyholder" chip.

**Operator panel** (demo only, `DEMO_MODE=1`, toggled with `Ctrl+Shift+D`):
- Reset demo (`POST /demo/reset`).
- Pick the insurer-sim scenario (`PUT :8200/v1/_scenario`).
- Show `PINE_MODE`.
- **Never visible by default.**

## 5. States and errors

- Every API state has a designed UI: loading (skeleton plus the step name), empty, error (message from the error code, plus retry).
- A `PrivacyGateBlocked` result shows a dedicated screen: "We couldn't safely de-identify this document; nothing was sent for analysis."
- LLM unavailable → the template explanation is shown silently with the "Template" note. No error.

## 6. Acceptance tests (Playwright; the mock API is enough for 1–4)

1. With mocks, scenes 1→10 can be navigated by keyboard only. Each scene renders from `fixtures/api` without console errors.
2. Every evidence chip in scenes 3–6 opens the drawer with non-empty content. **A fact without evidence renders a visible "No evidence" warning** (seeded fixture).
3. Scene 8 PAUSED renders the approved and final values for each material change, plus both the re-approve and cancel actions.
4. `formatINR`: 50,000,000 → "₹5,00,000"; 4,183,000 → "₹41,830"; 123 → "₹1.23".
5. Against the real API (S12), the household A hero flow completes in ≤ 12 clicks from scene 1.
6. The Simulated insurer chip appears in scene 8 and wherever `source_type=simulated_insurer`. The Simulated payment chip appears when `mode=mock`.

## 7. Do not build

- Login.
- A chat interface.
- Mobile-first layouts (desktop 1440px is the demo target; basic responsiveness only).
- Dark mode.
- i18n. Hindi is spoken in the S11 voice call only; the UI stays English.
- Claim Mode screens (future vision only, R1).
- A household B demo path (test fixture only, R1).
- Charts beyond the tranche timeline.
