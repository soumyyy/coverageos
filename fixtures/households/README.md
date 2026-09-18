# Synthetic households (all persons fictitious)

- **Household A.** Star Family Health Optima 5L floater, Mumbai (Andheri West). Continuous since 2019-11-01; renewal 2026-11-01.
  - The premium ₹36,500 is synthetic. Replace it with the captured quote for persona_a once available.
  - Raw PII: `fixtures/documents/household_a.source.json` only.
- **Household B.** Care (base) 5L floater, Mumbai (Powai). Continuous since 2022-10-01; renewal 2026-10-01.
  - Renewal notice dated 2026-08-20.
  - One claim of ₹85,000 settled 2026-09-10 (after the notice), recorded as user input.
  - The insurer-sim scenario `bonus_reduced_after_claim` uses it.
- `DEMO_TODAY=2026-09-25` for all demo runs.
- Regenerate with `make fixtures`. Never hand-edit generated JSON.
