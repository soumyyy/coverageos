# Round 2: the eight answers (submission text)

Status: v3, 2026-09-23. Deadline Fri 25 Sep 2026, 11:59 PM IST. Everything under each question heading is plain text meant to be pasted into the form as is (no diagrams, no repo paths). Research behind it: `docs/research/2026-09-21-pine-doc-answers.md`, `docs/research/2026-09-21-gnani-doc-answers.md`, `docs/research/2026-09-20-delhivery-rail.md`, `services/payments/spike/README.md`, `services/voice/spike/README.md`.

What is built today (so every claim below stays true): the payment gate, the payments service on Pine Labs, a simulated insurer, and the voice confirmation layer on Gnani's speech APIs, all with automated tests. Not built yet: the website, policy upload and extraction, Insurance Memory, the continuity rules engine and the recommendation engine. Those are designed and specified.

---

## 1. What is the outcome your agent is accountable for?

Every year, Coverage is accountable for a household renewing into the health cover that best meets the constraints it set, with no lapse, no lost waiting-period credit, and no rupee paid for a premium or terms the household did not approve.

## 2. What is the level of autonomy?

L2 by default, and L3 when the household switches it on inside limits it sets itself.

The most consequential thing Coverage does is pay an insurer. By default (L2) it never does that on its own judgement: for each renewal, change or port it proposes one specific option at one price, with the reasons and the evidence, and the person says yes or no. After the yes, the payment runs automatically but can only refuse, never choose: just before paying, Coverage asks the insurer for the final terms and pays only if they are exactly what was approved, for no more than the approved amount, within a short-lived signed authorisation. If anything differs, not a rupee moves and the decision goes back to the person with the difference shown. This gate is built and tested.

L3 is opt-in. When the household sets its constraints (budget ceiling, minimum cover, room type, hospitals that must stay in network, members who must stay covered) and is satisfied with them, it can choose "let Coverage act within these limits". From then on, a renewal whose final terms fall inside those limits goes ahead without asking, and anything outside them comes back for a yes or no. The same gate enforces it: under L2 the approved thing is one exact set of terms; under L3 it is the household's set of limits, and the gate checks the insurer's final terms against those limits instead of against a single snapshot. Today's gate implements the exact-match case; the limits check is the designed next step. The switch is off by default and can be turned off at any time.

We do not claim L4. Health insurance is regulated and often bought for someone's parents; an agent that picks and buys on its own and is judged only on "done" leaves nobody accountable for a wrong policy.

## 3. What are the states your agent goes through? Happy flow and unhappy flow.

There are two loops: a yearly loop, and a payment gate inside it.

Yearly loop, happy flow:
Onboard (upload the policy schedule once) -> Memory built (policy, members, and for each member the waiting periods served, moratorium progress and bonus earned) -> Watching -> Renewal window opens 60 days before the renewal date -> Evaluate the current policy and three alternatives against the household's constraints -> Recommend one option, with the reason and evidence for every option -> Confirm with the policyholder (read aloud in their language if they prefer, and a spoken or tapped yes) -> Approve one option at one price -> Payment gate -> Policy in force -> Memory updated with the new policy and its continuity clock -> Watching for next year.

Payment gate, happy flow:
Approved -> Consent requested -> Consent granted -> Mandate active -> Recheck the insurer's final terms -> Matched -> Signed payment authorisation issued (valid 120 seconds, bound to the terms and the amount) -> Paying -> Paid (receipt) -> Policy issued once against that payment -> Memory updated.

Unhappy flows, and what Coverage does:
1. Nobody responds before renewal. This is the failure that matters most for continuity. Coverage escalates on a schedule (60, 30, 15 and 7 days before the renewal date), moving from the website to SMS or WhatsApp to a voice call, and to a named family helper if one exists. Under L2 it never pays without a yes, so its last message states the exact date on which continuity is lost. Under L3, if a renewal of the current policy falls inside the household's limits, it renews rather than let the policy lapse.
2. The insurer changes the terms between approval and payment (for example, a room-rent cap appears). The gate pauses, shows the exact difference, makes no payment call, and asks again. Built and tested.
3. A port comes back with an underwriting loading, so the premium is above what was approved. Paused; a fresh consent is needed. Built and tested.
4. The new insurer declines a port after underwriting. The old policy must not lapse while a port is pending, so Coverage always keeps "renew the current policy" as a fallback with its own deadline, and switches to it.
5. The porting window has closed (the regulator's window is 30 to 60 days before renewal). Ports are dropped from the options and the reason is shown.
6. The policyholder says no, is unclear, or does not answer the voice confirmation. Nothing is approved. The fallback is a confirmation recorded in person by the family helper. Built and tested with recorded answers.
7. The uploaded document is unclear, or a field is extracted with low confidence. The person confirms each flagged field before anything is evaluated.
8. A fact nobody knows (for example, how an accrued bonus transfers on migration). It is listed as an unknown the person must acknowledge; Coverage never guesses it.
9. Payment fails, the insurer cannot be reached at recheck, or a payment authorisation is tampered with, expired or for a different amount. Nothing moves; a retry always starts with a fresh recheck. Built and tested.
10. No alternative beats the current policy. Coverage recommends renewing unchanged and says why.

## 4. On each rail, what does your agent leverage that already exists, and what must be built?

Pine Labs (payments and authorisation, our main rail). We tested it in Pine's sandbox.

Exists, and we use it:
- The agent payment protocol (HTTP 402, then a credential, then a receipt), which we ran end to end against a local merchant.
- Grantex consent with a spending budget. Live: consent, grant and budget allocation worked, and a debit above the budget was refused by Grantex itself.
- Hosted checkout through the Orders API. Live: we paid with the sandbox test card and polled the order to completion.
- Signed webhooks with documented retries and a stable event id for de-duplication.
- Subscription plans with a yearly frequency, a pre-debit notice 24 hours before each debit and automatic retries, per Pine's docs.

Does not exist, must be built, and what Coverage does meanwhile:
- A payment that is valid only if specific terms still hold. Pine binds an authorisation to a resource, an amount and an expiry, and nothing else; free-form metadata exists on orders but not on consents or credentials. Meanwhile: we built this layer ourselves. Coverage snapshots the approved terms, rechecks the insurer's final terms before paying, and issues a short-lived signed authorisation that the payment service verifies before any call to Pine. The terms fingerprint can also ride in the order metadata for the audit trail.
- A per-payment cap written into the consent. Pine's docs say a concrete cap can be requested at consent; in the sandbox that request was rejected as an invalid scope. Meanwhile: the cap is enforced by Grantex's budget and by our own gate.
- A mandate for a yearly premium that changes every year. A one-time mandate is a single debit valid for 60 days, so it cannot carry a renewal; plans can, but the premium differs each year. Meanwhile: yearly renewals are paid through hosted checkout after the household's approval. Also, approving a one-time mandate in the sandbox returned a server error on Pine's side, and card pre-authorisation is switched off for our test merchant, so we could not test authorise-now, capture-after-recheck.
- Pay-then-issue on the insurer side: a paid order must produce exactly one policy. We built an issuance step keyed to the payment reference, so a retried or replayed payment can never issue twice.

Gnani (voice). We tested its speech APIs live.

Exists, and we use it:
- Speech-to-text and text-to-speech in 10 Indian languages, plus Hinglish speech. Measured: about 1 second to generate a spoken sentence and 0.3 to 0.7 seconds to transcribe a short answer, with real-time streaming.
- Hindi recognised correctly, including answers such as "haan, sahi hai" and "nahi, abhi mat karo", returned in Devanagari.
- Voice agents that can place outbound calls to verified numbers, with a fixed greeting and closing.

Does not exist, must be built, and what Coverage does meanwhile:
- A verifiable spoken consent. Gnani's voice agents are prompt-driven between the fixed greeting and closing, and we found no way to ask one fixed question and capture a plain yes or no without a language model in the loop. For a financial approval that is not acceptable. Meanwhile: we built our own. A fixed script generated from the recommendation (no names, amounts spoken as words), a question, a read-back of what was heard, and a yes/no decision from fixed word lists in Hindi, Devanagari and English, with no language model.
- Attribution. Nothing records who answered, on which channel, what exactly was said to them, and when. We store it as evidence linked to the approval, with the transcript masked.
- A confidence score on each recognised answer, to reject a doubtful yes. Not in the response we receive. Meanwhile: the read-back turn must agree with the first answer, otherwise the result is "unclear".
- Browser access. The streaming endpoint needs connection headers a browser cannot send, and Chrome's default audio format is rejected. Meanwhile: a server-side bridge that also keeps the key off the browser.
- Outbound calls need a separate platform key and verified numbers, so today the conversation runs in the browser.

Delhivery (logistics). Not used. Coverage is paperless: the policy comes in as a PDF or photo and leaves as a digital receipt, so there is nothing to ship. We read the developer docs to be sure: they cover serviceability, pickup, tracking, reverse pickup and address checks for business shippers, and nothing that ties a pickup to a customer's approval or proves custody of a document.

## 5. Does your agent need a fourth rail? What would it do, and who should build it?

Yes: an insurance policy and quote rail. Coverage's weakest step is the start, where the household uploads a PDF and we extract the terms; its hardest step is knowing the market's current terms and prices. A rail that closes both would need three things, each with the household's consent:
1. Fetch the policy in force, with its members, sum insured, waiting periods served and claims, straight from the insurer.
2. Give a binding quote for a renewal, change or port as structured terms with a version and an expiry, not a brochure.
3. Issue, or hand over a port, against a payment reference, so a paid quote becomes exactly one policy.

Our payment gate already consumes exactly this shape: it compares the insurer's final terms with the approved ones.

Who should build it: Bima Sugam (Bima Sugam India Federation), the regulator-backed insurance platform owned by the insurers themselves. It is neutral and regulated, and it is designed to hold standardised products and policy servicing in one place, though consumer access has been delayed repeatedly. The insurance repositories that already hold e-policies for free (NSDL and CAMS) are the source for the first call. Meanwhile, Coverage works from uploads and a simulated insurer, and says so.

## 6. How will a human interact with your agent?

Mainly through a website, with voice as an accessibility layer on the same flow. It is for anyone managing health insurance for themselves or their family; most often an older policyholder looking after their own cover, with a family member optionally added as a helper.

The website, in order:
1. Upload the policy schedule (PDF or phone photo).
2. See what was hidden before any processing (names, phone numbers, policy numbers) and confirm any field Coverage is unsure about.
3. Insurance Memory: each member, the policy, and the continuity each member has earned.
4. Constraints: budget, minimum cover, room type, hospitals that must stay in network, and the switch that lets Coverage act inside these limits (off by default).
5. Recommendation: the current policy and three alternatives. Each option says why it was or was not recommended, each reason opens its source (the page and line of the policy document, or the regulation it rests on), and unknowns are listed plainly.
6. Approve one option at one price, then give payment consent.
7. "Checking the insurer's final terms", then either paid with a receipt, or paused with the exact difference and a button to decide again.

Coming back each year: the website cannot reach someone who has not opened it, so reminders go out by SMS or WhatsApp 60, 30, 15 and 7 days before renewal, and finally a voice call.

Voice: at the confirmation step the recommendation is read aloud in the person's language and they answer yes or no by speaking, which helps people who find reading or typing hard. This is built as a browser session on Gnani's speech APIs; a phone call to the policyholder is the next step. If voice fails, a family helper can confirm in person and that is recorded instead.

## 7. What is the name of your agent?

Coverage.

## 8. Which Indian company has the best chance of creating an agent just like yours?

PolicyBazaar, with Acko close behind. PolicyBazaar already has quotes across insurers, the integrations to issue policies, and a large renewal and portability book; Acko is a digital-first insurer that runs its whole stack through APIs. Each has most of the pieces. Neither is likely to build this particular agent, because it works against how they earn: they are paid when a policy is sold or renewed, while Coverage will often tell a household to keep its policy, cut cover it does not need, or port away and take its earned waiting periods with it. That is why this agent should sit on the household's side, with such companies as partners rather than owners.
