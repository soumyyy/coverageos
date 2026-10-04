# The insurance problems people face, and what Coverage does about each

Coverage is an agent that takes insurance off a household's plate. Upload a policy once; Coverage keeps track of
renewals, reads the fine print, compares options against what the family actually needs, asks the policyholder in
her own language, and pays only the exact amount she approved. The yearly decision and the overhead stop being the
family's job.

What is live today: health insurance renewal for a household, policy reading with page citations (a life
benefit illustration layout is supported), a recommendation and consent agent on Pine Labs' AgenticOrg, Hindi voice
through Gnani on Telegram, and Pine Labs UAT checkout. Motor and broader life comparison are next.

| Problem people run into | Why it hurts | What Coverage does | Status |
|---|---|---|---|
| **Fine print nobody reads**: room-rent caps, co-pays, disease sub-limits | A room-rent cap can cut the whole hospital bill in proportion, not just the room charge. Families find out at claim time. | Reads every page of the policy and cites the page for each fact. A room cap is flagged as a gap against the family's needs, not buried in a PDF. | Live |
| **The missed renewal** | A lapsed health policy can mean losing years of waiting periods already served for pre-existing conditions. | Tracks the renewal date and starts work 60 days before, with reminders at 30, 15 and 7 days and a family-helper escalation if nobody answers. | Designed and specified (schedule in prompt v0); reminders over Telegram |
| **Switching and losing continuity** | Porting or "upgrading" carelessly can restart waiting periods on new cover. | Compares renew, migrate and port options with continuity spelled out: which waits carry over, which restart. Keeps "renew the current policy" as the fallback. | Live |
| **Mis-selling and pushed products** | Plans sold for the seller's benefit, savings products sold as protection, the wrong cover for the household. | Recommends against the household's own constraints (budget, cover, hospital, room rent) and gives a reason for every option it rejects. Unknowns stay visible instead of being guessed. | Live |
| **Outdated or withdrawn plan versions** | An illustration or wording that no longer matches what the insurer sells. | Checks the document's UIN against the insurer's version list and flags withdrawn versions. | Live for supported layouts |
| **Someone else saying yes** | A relative, an agent or a helper "approves" on the policyholder's behalf. | Only the policyholder can approve. A yes with a question or a condition ("haan, but how much?") is not a yes. A clear yes is read back word for word before anything is paid. | Live (agent) |
| **Terms that change after you agree** | The final quote quietly differs from what was explained: a higher premium, a new room cap. | Before paying, re-checks the final terms against what she approved. If anything changed, nothing is charged and she is asked again. | Live (agent and app); final-terms rail mocked |
| **Fake "IRDAI bonus" calls and OTP scams** | Callers pose as the regulator or the insurer to get OTPs, card numbers or a "processing fee". IRDAI itself states it does not sell policies or announce bonuses. | Coverage never asks for an OTP, card number, bank details or UPI PIN, and tells the policyholder not to share them if she offers. Payment happens only on Pine Labs' hosted checkout. | Live (agent rule) |
| **Paying the wrong amount, or to the wrong place** | Payment links and amounts that do not match what was agreed. | One order per approval, for the exact approved amount in paise, bound to the approved terms; only "processed" counts as paid, and a failed attempt is never silently retried as a new order. | Live (Pine UAT) |
| **Too many policies, too many dates** | Health for parents, life cover, the car, add-ons and riders, each with its own renewal and paperwork. | One place for the household's policies and dates, with one agent watching all of them. | Health live; life reading live; motor next |

Sources for the problem descriptions: IRDAI's public caution on spurious calls (reproduced on insurer documents,
e.g. "IRDAI is not involved in activities like selling insurance policies, announcing bonus or investment of
premiums"); standard health policy wordings on room-rent limits and proportionate deduction; IRDAI portability
guidance on waiting-period credit up to the previous sum insured.
