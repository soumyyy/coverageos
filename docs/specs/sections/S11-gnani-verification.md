# S11: Gnani verification call

- **Wave:** 3. Run the access spike in Wave 1 in parallel, time-boxed to half a day once credentials arrive.
- **Depends on:** S00, S03 (evidence persistence via repo), S05 (`extra_evidence` resolution), S08 (routes).
- **Owns:** `services/core/app/verification/**`, `services/voice/**` (only if a separate process is needed), `docs/demo/voice-script.md`
- **Human prerequisite:** Gnani API access via Ken or partner office hours. Answer Q4: is outbound calling or a voice agent available, or only STT/TTS? Is Hindi/Hinglish supported?

## 1. Purpose

Keep the Round 1 promise: *"the agent refuses to recommend until one ambiguity is resolved; a Gnani call obtains clarification and stores it as attributable evidence; the decision changes."*

V1 resolves **one unknown type**, `BONUS_TRANSFER_TERMS` (emitted by S04 for migrate and port): *"Will my accumulated loyalty/cumulative bonus carry over if I migrate to <product> at <SI>?"*

## 2. Flow

```
Scene 6 "Verify with insurer (voice)"
 → POST /api/verifications {household_id, recommendation_id, unknown_code}
 → VerificationTask(pending) + question built from template (tokens only, no PII)
 → voice session (option A or B) → transcript
 → structured extraction of transcript: {resolved: bool, answer: "carried"|"not_carried"|"partial"|"unclear", amount_or_percent?, conditions?, counterparty_label, said_at_offset_s}
 → Evidence(source_type=insurer_communication, method=voice_transcript, excerpt=<verbatim transcript lines>, confidence per extraction, captured_at)
 → VerificationTask(completed) → audit verification.completed
 → POST /policies/:id/analysis with extra_evidence → new Recommendation (confidence may change; unknown removed only if resolved=true)
```

**Attribution** (the Round 1 ask of "verifiable delegated representation"). Every voice evidence item stores:
- the call/session id
- start time
- counterparty label (e.g. "Star Health customer care (simulated)")
- the question asked
- verbatim answer lines with timestamps
- a sha256 of the audio or transcript file (stored in `data/voice/`)
- whether the counterparty was simulated

## 3. Implementation options (choose after the spike; record the decision in `docs/demo/voice-script.md`)

- **Option A: Gnani voice agent places a real call** to a phone number answered by a **teammate role-playing the insurer helpdesk**, following a script.
  - The agent speaks the question, listens, and confirms back ("So the bonus carries over in full, correct?").
  - Transcript and recording are fetched through the Gnani API.
- **Option B: Browser voice session** using Gnani STT and TTS.
  - CoverageOS speaks the question through Gnani TTS in the web app.
  - The teammate answers on a microphone; Gnani STT transcribes.
  - The same confirm-back turn happens.
- **Both options** label the counterparty **simulated** in the UI and the evidence. **Never call a real insurer during the demo.**
- **The answer content must be true:**
  - Before the finale, a human calls the real insurer's helpdesk (or reads the migration clause) to learn the actual bonus-transfer answer.
  - Record that finding in `docs/demo/voice-script.md` with its date and source.
  - The role-play answer must match the finding. If the real answer is "not carried", the demo shows the decision reacting to that.

## 4. Interfaces

```python
# verification/service.py
def request(household_id, recommendation_id, unknown_code) -> VerificationTask
def complete_from_transcript(verification_id, transcript: list[TranscriptLine], meta: CallMeta, llm: LLMAdapter | None) -> VerificationTask
# verification/voice_client.py — thin wrapper over Gnani APIs (option A or B); FakeVoiceClient replays fixtures/voice/*.json
```

- **Transcript extraction:**
  - LLM JSON schema with a verbatim excerpt; excerpts are verified against the transcript text (S02 matcher).
  - Deterministic fallback: keyword rules ("carry forward", "will be carried", "retained" → carried; "will not", "lapse", "reset" → not_carried) with confidence 0.6, flagged for user confirmation.
- `resolved = answer ∈ {carried, not_carried, partial}` and `confidence ≥ 0.8` (or user-confirmed).

## 5. Acceptance tests

1. `FakeVoiceClient` "carried" transcript → evidence created, `resolved=true`. Re-analysis removes `BONUS_TRANSFER_TERMS`, and confidence moves medium → high for household A migrate (per S05 test 7).
2. "unclear" transcript → `resolved=false`; the unknown remains; the UI shows "Insurer could not confirm".
3. The transcript and question contain no vault raw values (guard).
4. The evidence drawer renders the voice evidence with the simulated counterparty chip.
5. **Spike deliverable:** `services/voice/spike/README.md` with a working API call sample (STT and/or outbound call) against real Gnani credentials.

## 6. Do not build

- Calling real insurers from the product.
- Hindi UI.
- Parent-facing voice assistant (post-finale).
- Resolving unknowns other than `BONUS_TRANSFER_TERMS`.
- Storing call audio in git.
