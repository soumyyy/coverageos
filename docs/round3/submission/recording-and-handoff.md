# Recording and owner handoff

## Recordable now: own-app UI, synthetic example

1. Open https://coverage.eclipsn.com/dashboard. Show the five onboarding steps and switch to the policyholder view.
2. Open the reference library. Show separate life and health categories, a UIN/source-page link, evidence gaps and two health options with variant/room/copay differences. Expand provider discovery and search a name; say that it is source-listed company discovery, not a verified offer.
3. Return to documents. Add the clearly labelled life sample; show that comparison is locked until review. Keep the “synthetic” label visible. Do not open the original private policy PDF in the recording.
4. Review and confirm the sample facts. Run the comparable-offers check. Show the missing date/expiry/budget evidence and no follow-up winner. Download the rule trace if useful.
5. Select the sample as a follow-up preference, continue and show checkout unavailable. State that new real insurer quotes and final-term verification are needed.

This is an own-app UI walkthrough, without narration or partner execution. It is not the required complete platform recording.

## Platform continuation: needs shared signed-in browser

The preview automation host was unavailable initially on 4 October. The shared Browser surface was opened through native T3 computer use and the owner signed in. A fresh personal Pine Test Connection still showed only “Connection test failed”; native window changes/capture errors then interrupted further work. No credentials or session values were captured. Claude is separately recording the fallback portal conversations in `r3/trailer`; coordinate before editing the same agent.

1. Read back current original-agent connector state and actual Test Connection response. Preserve a redacted response and timestamp, since the last failure is dated 2 October.
2. If fixed, attach only the healthy authorised connector; verify KB retrieval and tool names. Keep platform readiness, scopes and HITL checks intact.
3. Otherwise use Coverage Recommendations only within the organiser-accepted scope. It has no tools and snapshot sources; HITL stays visible. Do not say that it fetched quotes or created checkout.
4. Review and test [fallback v2 draft](../prompts/recommendation-fallback-v2-draft.md), designed to address the previous omitted Decision log, underwriting caveat and premium-in-words defects. Record each failure and rerun before marking it saved or passing.
5. Execute the ten cases using the [eval specification](../evals.md). The E07 timeout variant is a separate attempt of E07. Capture platform traces, actual channel delivery, Gnani audio evidence and decision logs; use a disposable evaluation environment. Do not reset the shared deployed mock state merely to prepare the suite.
6. Ask two different humans to perform the permitted reruns. Do not speak or type their approvals on their behalf. Silence timing needs real elapsed time or an authorised platform clock, never fabricated timestamps.

## Separate local technical UAT checkout: needs human consent and card input

Local stack: `python3 scripts/dev-rails.py --mode fallback_checkout`.
Open http://127.0.0.1:3100/sandbox-checkout. This screen uses the **Test Flagship synthetic ₹52,000 fixture**, separate from the Sharma ₹44,200 fallback recommendation. It uses a simulated insurer, real Grantex consent and Pine UAT.

1. Read the fixture and acknowledge it. A new UAT consent/order is an explicit human rehearsal, not execution of a personal insurance choice.
2. Human completes the Grantex passkey approval. Return the full callback URL directly into the local screen; code/state must not enter logs, screenshots, submission files or chat exports.
3. Run the final-term check. Matching terms may open Pine's hosted UAT checkout. Human enters the provider's test card there, never into agent chat. Read actual order status; only a verified success may support “paid”. Issuance remains simulated.
4. Run a separate changed-term fixture, showing the gate stopping before a charge and requiring fresh consent. Record refusal/unclear consent as no approval. Avoid an automatic payment retry; read the existing order first.
5. Export only sanitised evidence. Label operator actions, payment amount, simulator role and distinct quote/hash. Do not conflate this UAT fixture with a real insurer offer or platform-initiated execution.

The public dashboard intentionally has no enabled payment execution. No new live consent/order was created during independent UI work.

## What the owner must supply or do

- Keep the signed-in shared preview open and coordinate the concurrent Claude recording. Platform connector repair or an accepted fallback remains necessary.
- Supply a redacted issued-policy/health schedule and fresh comparable quotes, if the submission claims a real personalised case.
- Obtain organiser acceptance of the explicit platform fallback and channel/capability scope. A ready-to-forward question is in the evidence ledger; it has not been sent.
- Perform actual passkey and UAT test-card actions, and arrange the two human reruns. Confirmations cannot be substituted by an agent.

Persistent private accounts/storage, the complete continuity/recommendation planner and production insurer integration are later implementation work; they are not claimed by this demo.
