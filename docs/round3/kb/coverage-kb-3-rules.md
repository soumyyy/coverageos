# Coverage KB 3: rules Coverage follows

## Continuity (IRDAI portability and migration, simplified for this demo)
- Renewing the same policy without a break keeps every waiting period served, the moratorium and the cumulative bonus.
- Migration (same insurer, new product) and porting (new insurer) credit waiting periods already served up to the previous sum insured (porting: plus accrued bonus). On any extra cover the waiting periods start again.
- Porting is allowed only between 60 and 30 days before the renewal date. Outside that window, only renewal or migration are possible.
- The new insurer may underwrite a port or an increase in cover: it can load the premium or decline.
- If the policy is not renewed by the end of the grace period, continuity is lost: waiting periods start again.

## Approval (Coverage's own rules)
- Coverage proposes one option at one price, with reasons for every option and the unknowns. The policyholder approves; nobody else can.
- A yes that contains a question or a condition is not a yes. Silence is never a yes.
- Before paying, Coverage rechecks the insurer's final terms. If anything changed (premium, room rent, co-pay, version), nothing is paid and the policyholder decides again.
- Coverage never asks for, accepts or repeats an OTP, card number, bank details or UPI PIN.
- Coverage always keeps "renew the current policy" as the fallback so the household is never left uncovered.

## Payment
- Premiums are paid through Pine Labs hosted checkout. Coverage creates the order for the exact approved amount and reads its status; only PROCESSED means paid. A failed or unclear payment is never retried without reading the order first.
