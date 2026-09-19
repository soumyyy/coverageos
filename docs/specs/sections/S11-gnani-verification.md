# S11: Gnani household voice confirmation

- **Revised in R1 (2026-09-19).** S11 no longer calls the insurer. It is a thin voice layer between CoverageOS and the household's elderly policyholder.
- **Wave:** spike in Wave 0 (keys exist, half a day). Build in Wave 2.
- **Depends on:** S00. S01 (`privacy.mask` for transcripts), S06 (approval creation reads the evidence), S08 (routes). Use fakes for all three until they land.
- **Owns:** `services/core/app/verification/**`, `services/voice/**` (only if a separate process is needed), `docs/demo/voice-script.md`
- **Human prerequisites:**
  - The Gnani spike answers Q4: are outbound calls (voice agent) available, or only STT/TTS? Is Hindi supported?
  - A teammate's phone number in `.env` as `DEMO_CALLEE_PHONE`. That teammate plays the policyholder.

## 1. Purpose

Keep the Round 1 promise that voice is load-bearing, in the place where it matters to a family: **the person who owns the policy is often an elderly parent who will not open a web app.**

Household A: the daughter (MEMBER_03) manages the policy, and her father (MEMBER_01, 64) is the policyholder. Before the daughter can approve a change, CoverageOS calls the father:
1. It explains the chosen option in plain Hindi (or English): what changes, what continuity survives, what resets, the new premium, and the main downside.
2. It asks for a yes or no.
3. It confirms back what it heard.
4. It stores the answer as attributable evidence, which S06 links to the approval.

The call does not decide anything, and it never takes payment details. It informs the policyholder and records their consent.

## 2. Flow

```
Scene 7 "Confirm with policyholder (voice)"
 → POST /api/verifications {household_id, recommendation_id, candidate_id, purpose:"household_confirmation", callee_member_token:"MEMBER_01", language:"hi-IN"}
 → VerificationTask(pending) + script built from a template (§3)
 → voice session (option A or B, §4): speak script → listen → confirm back → listen
 → raw transcript encrypted to data/voice/<verification_id>.json
 → privacy.mask(transcript)  (names or numbers the callee says are tokenised before storage)
 → classify outcome (§5): confirmed | declined | unclear | no_answer
 → Evidence(source_type=household_communication, method=voice_transcript, excerpt=<masked answer lines>, confidence)
 → VerificationTask(completed, outcome, evidence_id) → audit verification.completed
 → scene 7 shows the outcome; "Approve" is enabled only if outcome = confirmed (or the in-app fallback is ticked)
```

**Optional second touchpoint (build only if Wave 2 has time): `pause_notice`.** When the gate pauses (S06 `paused_terms_changed`), the same machinery places a short call: "The insurer changed the terms before payment. We did not pay. Your daughter will ask you again." It is informational only, and no outcome is required.

**Attribution** (the Round 1 ask of "verifiable delegated representation"). Every voice evidence item stores:
- the call or session id and the channel (`gnani_outbound_call`, `gnani_browser_session` or `fake`)
- the start time and the language
- the callee token and relationship label (MEMBER_01, "Father, policyholder")
- the exact script that was spoken
- the masked answer lines with timestamps
- a sha256 of the raw transcript or audio file
- `simulated_counterparty: true` in the demo, because a teammate plays the father

## 3. Script template (`verification/scripts.py`, deterministic, no LLM)

- Built only from the Recommendation and the chosen Candidate: action, product display name, sum insured, premium, the top 2 `verdict_reasons`, the top "survives" and "resets" items from the ContinuityReport, and the main counter-risk.
- It uses relationship labels ("aapki beti", "your daughter") and never names, phone numbers or policy numbers. `privacy.guard.assert_masked` runs on the script before the voice client receives it.
- Money is spoken in Indian words ("das lakh", "ten lakh"). Formatting comes from one helper with tests.
- Hindi and English templates live side by side. Keep each script under 45 seconds when spoken.
- The final question is fixed: *"Kya aap is badlaav ke liye haan kehte hain? Kripya haan ya na boliye."* / *"Do you agree to this change? Please say yes or no."*
- The confirm-back turn is fixed too: *"Maine suna: <haan/na>. Kya yeh sahi hai?"*
- The Hindi text is written by a human in `docs/demo/voice-script.md` and read back once by a native speaker before 5 Oct.

## 4. Voice channel options

**Decision (S11.1 spike, 2026-09-19): option B.** Our key works for Gnani's speech APIs (`api.vachana.ai`: Hindi/Hinglish TTS and STT, round trip verified, about 1 s TTS and 0.3–0.7 s STT). It does **not** work for outbound calls (`api.inya.ai` returns 401; calling needs a Platform key, a pre-built agent and a whitelisted number). Option A stays a stretch if Gnani grants a Platform key. Evidence and samples: branch `worktree-agent-a5870e084ea54d528`, commit `aa0fd55`, `services/voice/spike/README.md` (merge it before building S11).

Build notes from the spike:
- The browser's microphone audio must go through a server-side proxy to the STT WebSocket, because browsers can't set the upgrade headers.
- STT rejects Chrome's default WebM; record Ogg/Opus or convert to 8 kHz WAV.
- Space requests at least 1 s apart (a third back-to-back call got a 429).
- Send a non-default User-Agent (Cloudflare blocks the default Python one).

Original options, for reference:

- **Option A: a Gnani voice agent places a real outbound call** to `DEMO_CALLEE_PHONE`, which a teammate answers as the father.
  - The agent speaks the script, listens, and confirms back.
  - The transcript (and recording, if available) is fetched through the Gnani API.
- **Option B: a browser voice session** using Gnani TTS and STT.
  - The web app speaks the script through Gnani TTS.
  - The teammate answers into a microphone, and Gnani STT transcribes.
  - The same confirm-back turn happens.
- **Both options** label the callee "Simulated policyholder (teammate)" in the UI and in the evidence.
- **Fallback, always available:** the approval screen has a checkbox, "I confirmed this with the policyholder in person". Ticking it creates `user_input` evidence. The payment path never depends on voice working.

## 5. Outcome classification (deterministic)

- The input is the masked transcript lines spoken by the callee after the question.
- Keyword rules, Hindi and English. **STT `hi-IN` returns Devanagari** (S11.1 spike), so match both scripts:
  - `confirmed`: haan, haa, ji haan, theek hai, sahi hai, manzoor, हाँ, हां, जी हाँ, ठीक है, सही है, मंज़ूर, yes, okay, agree.
  - `declined`: nahi, na, mat karo, ruko, नहीं, ना, मत करो, रुको, no, don't, stop.
  - Anything else, or both kinds of word present: `unclear`.
  - No speech within 10 seconds: `no_answer`.
- The confirm-back answer must agree with the first answer. If it doesn't, the outcome is `unclear`.
- Confidence: 0.9 when both turns agree, 0.6 otherwise. Only `confirmed` with confidence ≥ 0.8 satisfies S06.
- No LLM in this module. It keeps the voice layer thin and testable.

## 6. Interfaces

```python
# verification/service.py
def request(household_id, recommendation_id, candidate_id, purpose, callee_member_token, language) -> VerificationTask
def complete(verification_id, transcript: list[TranscriptLine], meta: CallMeta) -> VerificationTask   # masks, classifies, writes evidence, audits
# verification/voice_client.py
class VoiceClient(Protocol):
    def run(self, script: str, language: str) -> tuple[list[TranscriptLine], CallMeta]
# GnaniOutboundClient (option A) or GnaniBrowserSession (option B), plus FakeVoiceClient, which replays fixtures/voice/*.json
```

- `TranscriptLine = {speaker: "agent"|"callee", text, t_start_s, t_end_s}`.
- S06 reads the result only through the `Evidence` and `VerificationTask` contracts.

## 7. Acceptance tests

1. `FakeVoiceClient` "haan" + "haan, sahi hai" → outcome `confirmed`, confidence 0.9, evidence `household_communication` created, audit `verification.completed` appended.
2. "nahi" → `declined`. S06 `create_approval` with this evidence raises `POLICYHOLDER_NOT_CONFIRMED`.
3. "haan" then "nahi" in the confirm-back turn → `unclear`.
4. The script for household A's chosen candidate contains no vault raw values (guard), and it contains the premium and the top verdict reason.
5. Devanagari transcripts ("हाँ सही है", "नहीं अभी मत करो") classify as `confirmed` and `declined`.
6. A transcript in which the callee says a family member's real name is stored masked: the name becomes a `MEMBER_nn` token.
6. The evidence drawer renders voice evidence with the "Simulated policyholder" chip, the channel, the script and the answer lines.
7. **Spike deliverable:** `services/voice/spike/README.md` with a working API sample (an outbound call, or TTS + STT) against real Gnani credentials, a Hindi sample, and the option A/B decision.

## 8. Do not build

- Calling insurers, or any other third party.
- Taking payment details, OTPs or medical disclosures over voice.
- Free-form conversation or an LLM voice agent persona. The call follows the fixed script.
- Resolving `unknowns` by voice. `BONUS_TRANSFER_TERMS` stays an unknown that the user acknowledges at approval.
- A Hindi UI.
- Storing call audio in git.
