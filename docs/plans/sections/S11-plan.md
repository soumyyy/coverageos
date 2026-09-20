# S11: Household voice confirmation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Before the daughter (MEMBER_03) can approve a change, CoverageOS speaks a fixed Hindi (or English) script to the policyholder father (MEMBER_01) in a browser voice session, listens for yes/no, confirms back, and stores the answer as attributable evidence that S06 links to the approval.

**Architecture:** A pure-Python package `app/verification` with a deterministic core (number words, script templates, keyword classifier, evidence service) and a thin edge (Gnani TTS/STT clients, a server-side WebSocket bridge to the browser, a small browser module). Every external thing sits behind a Protocol with a fake, so all of the logic is tested offline. No LLM anywhere in this section.

**Tech Stack:** Python 3.12, FastAPI (+ WebSocket), httpx, `websockets`, Pydantic v2 contracts from S00, pytest. Browser: plain ES module + AudioWorklet (no framework).

**Spec:** `docs/specs/sections/S11-gnani-verification.md` (read all of it, especially §4 build notes, §5 classifier, §7 acceptance tests, §8 do-not-build). Live API facts and working samples: `services/voice/spike/README.md`. Shared seams: `docs/plans/sections/rail-slice-interfaces.md` (S11 only needs the `Evidence` and `VerificationTask` contracts from it).

## Global Constraints

- **No LLM** in `app/verification`. Script, money words, classification are all deterministic.
- **Owned paths only:** `services/core/app/verification/**`, `services/core/tests/verification/**`, `services/voice/**`, `fixtures/voice/**`, `docs/demo/voice-script.md`. Three tiny shared-file edits are allowed and must be called out in the PR description: one `include_router` line in `services/core/app/main.py`, `httpx` added to `dependencies` in `services/core/pyproject.toml` (then `uv lock`), and new names in `.env.example` (`VOICE_CHANNEL`, `VOICE_FAKE_SCENARIO`, `VOICE_TTS_VOICE`). No other file outside the list. **Do not edit `services/core/app/contracts/`**; if you need a contract change, stop and raise it as a separate `contracts/<change>` PR.
- **Contracts, not redefinitions:** import `Evidence`, `SourceType`, `ExtractionMethod` from `app.contracts.common`, `VerificationTask` from `app.contracts.verification`, `Recommendation`/`Candidate` from `app.contracts.decision`, `ContinuityReport` from `app.contracts.continuity`, `AuditEvent` types from `app.contracts.audit`. Use `app.ids.new_id("ver"|"ev")` and `app.clock.now_iso()`.
- **Privacy:** the spoken script uses relationship labels only ("aapki beti", "your daughter"): never names, phone numbers or policy numbers. Every transcript is masked before it is stored in an Evidence excerpt or attribution record. Raw transcripts and audio go under gitignored `data/voice/` only. No secrets, phone numbers or captured API responses in the repo. The Gnani key only ever lives on the server: it never reaches the browser.
- **Money** is integer paise everywhere; the only place it becomes words is `words.py`. Dates are ISO strings.
- **Rate limit:** Gnani returns 429 on a third back-to-back request. Space calls at least 1.2 s apart, back off on 429, and never burst in tests (tests use fakes; only the live smoke touches the network). Send a non-default `User-Agent` (Cloudflare blocks the default Python one).
- **Payment never depends on voice.** The fallback is an in-app "confirmed in person" path (Task S11.7). Voice failing must never block anything else.
- TDD, one commit per task, plain commit messages (`feat(S11): ...`), no `Co-Authored-By` lines, no AI mentions, no direct commits to `master`. `make test` and `make contracts-check` must pass before a task is reported done.

## Rulings already made (do not re-litigate)

1. **Channel is option B**: browser voice session using Gnani TTS + STT. Option A (real outbound call) is out of scope unless Gnani grants a Platform key later; the `VoiceClient` protocol keeps that door open.
2. **`VoiceClient.run` is `async`** (spec §6 shows it sync). A browser session is inherently async (WebSocket both ways).
3. **Confirm-back semantics.** Turn 1 is the yes/no on the change. Turn 2 asks "Maine suna: haan/na. Kya yeh sahi hai?", so a "haan" in turn 2 means "yes, you heard me correctly", and it confirms turn 1's answer whichever way turn 1 went. Outcome table (Task S11.3): turn 1 confirmed + turn 2 yes → `confirmed` 0.9; turn 1 declined + turn 2 yes → `declined` 0.9; turn 2 no, unclear or silent after a confirmed turn 1 → `unclear` 0.6; turn 1 declined with no usable turn 2 → `declined` 0.6 (a decline is never upgraded, and never blocks); turn 1 unclear → `unclear` 0.6 with no confirm-back; no speech in turn 1 → `no_answer`. Only `confirmed` with confidence ≥ 0.8 satisfies S06.
4. **No retry loops.** One pass. If it is unclear, the outcome is `unclear` and the UI offers the in-person fallback.
5. **Raw transcript at rest:** spec §2 says encrypted; S01's vault does not exist yet. Store the raw transcript through a `RawStore` port with a plain-file default under `data/voice/raw/`, and note in the PR that encryption arrives when S01's vault lands. Do not add your own crypto.
6. **S01 `privacy.mask` and S06/S08 do not exist yet.** Use the `Masker`, `EvidenceSink` and `AuditSink` ports in Task S11.4 with in-memory fakes. Integration later is a one-file adapter each.
7. **Attribution record.** The `Evidence` contract has no channel/script fields, so the attribution lives in a masked JSON record `data/voice/<verification_id>.json`, which is exactly what `VerificationTask.transcript_ref` points at (see `fixtures/api/VerificationTask.json`). The UI evidence drawer (S09) reads it through `GET /api/verifications/{id}`.
8. **Hindi text is drafted here and verified by a native speaker.** Templates in code are the drafts; `python -m app.verification.scripts --dump` writes `docs/demo/voice-script.md` so the native speaker reviews exactly what will be spoken. Any correction goes into the templates and the tests.

## File map

```
services/core/app/verification/__init__.py
services/core/app/verification/models.py        TranscriptLine, CallMeta, SessionResult
services/core/app/verification/words.py         rupees -> spoken Hindi / English words
services/core/app/verification/phrases.py       reason-code -> Hindi phrase table, action phrases
services/core/app/verification/scripts.py       deterministic script builder + --dump
services/core/app/verification/classify.py      keyword classifier (Hindi Devanagari + Latin + English)
services/core/app/verification/ports.py         Masker, EvidenceSink, AuditSink, RawStore, TaskStore protocols + fakes
services/core/app/verification/service.py       request(), complete(), confirm_in_person()
services/core/app/verification/voice_client.py  VoiceClient protocol, FakeVoiceClient
services/core/app/verification/session.py       transport-agnostic 2-turn session engine
services/core/app/verification/gnani.py         GnaniTTS, GnaniSTTStream (server side)
services/core/app/verification/router.py        REST + WebSocket bridge
services/core/app/verification/smoke.py        live TTS->STT smoke (python -m app.verification.smoke)
services/core/tests/verification/...            one test file per module above
fixtures/voice/*.json                           fake call transcripts (Task S11.4)
services/voice/browser/voice-session.js         mic capture + playback ES module
services/voice/browser/pcm-worklet.js           AudioWorklet: downsample to 16 kHz s16le
services/voice/browser/demo.html                standalone manual test page
services/voice/README.md                        how to run the manual test
docs/demo/voice-script.md                       generated by --dump, then human-checked
```

**Prerequisite:** S00 merged to master (it is). Start from `origin/master` in your own worktree per `CONTRIBUTING.md`:
```
git fetch origin
git worktree add ../cos-S11 -b sec/S11-voice origin/master
cd ../cos-S11 && make setup
```

## Task order

S11.1 → S11.2 (scripts need words). S11.3 is independent of both (run it in parallel if you like). S11.4 needs S11.2 and S11.3. S11.5 needs S11.4. S11.6 is independent (pure client code, mocked HTTP). S11.7 needs S11.4, S11.5, S11.6. S11.8 is independent of Python (needs the WS event names from S11.7 §3). S11.9 last. S11.10 is a stretch.

---

### Task S11.1: Money in spoken words

**Files:**
- Create: `services/core/app/verification/__init__.py` (empty), `words.py`
- Test: `services/core/tests/verification/__init__.py` (empty), `test_words.py`

**Interfaces:**
- Produces `spoken_rupees(paise: int, lang: Literal["hi-IN","en-IN"]) -> str`.
- Produces `spoken_months(months: int, lang) -> str` (for "84 months served").

Rules: whole rupees only (paise must be a multiple of 100, else `ValueError`); split the rupee amount Indian-style into crore / lakh / thousand / hundred / rest; English uses "ten lakh", "fifty-two thousand"; Hindi uses Devanagari words. Hindi needs the irregular 0–99 table below (copy it verbatim into `words.py`; the native-speaker read-back in S11.9 is the final check).

```python
HI_0_99 = [
 "शून्य","एक","दो","तीन","चार","पाँच","छह","सात","आठ","नौ","दस","ग्यारह","बारह","तेरह","चौदह","पंद्रह","सोलह","सत्रह","अठारह","उन्नीस",
 "बीस","इक्कीस","बाईस","तेईस","चौबीस","पच्चीस","छब्बीस","सत्ताईस","अट्ठाईस","उनतीस",
 "तीस","इकतीस","बत्तीस","तैंतीस","चौंतीस","पैंतीस","छत्तीस","सैंतीस","अड़तीस","उनतालीस",
 "चालीस","इकतालीस","बयालीस","तैंतालीस","चौवालीस","पैंतालीस","छियालीस","सैंतालीस","अड़तालीस","उनचास",
 "पचास","इक्यावन","बावन","तिरपन","चौवन","पचपन","छप्पन","सत्तावन","अट्ठावन","उनसठ",
 "साठ","इकसठ","बासठ","तिरसठ","चौंसठ","पैंसठ","छियासठ","सड़सठ","अड़सठ","उनहत्तर",
 "सत्तर","इकहत्तर","बहत्तर","तिहत्तर","चौहत्तर","पचहत्तर","छिहत्तर","सतहत्तर","अठहत्तर","उन्यासी",
 "अस्सी","इक्यासी","बयासी","तिरासी","चौरासी","पचासी","छियासी","सत्तासी","अट्ठासी","नवासी",
 "नब्बे","इक्यानबे","बानवे","तिरानवे","चौरानवे","पंचानवे","छियानवे","सत्तानवे","अट्ठानवे","निन्यानवे",
]
```
Hindi units: करोड़ (crore), लाख (lakh), हज़ार (thousand), सौ (hundred). Compose "दस लाख", "बावन हज़ार", "पाँच लाख पचास हज़ार", "एक करोड़", "पाँच हज़ार".

- [ ] **Step 1: Write the failing tests**

```python
import pytest
from app.verification.words import spoken_rupees, spoken_months

@pytest.mark.parametrize("paise,lang,expected", [
    (100_000_000, "en-IN", "ten lakh rupees"),
    (100_000_000, "hi-IN", "दस लाख रुपये"),
    (5_200_000,   "en-IN", "fifty-two thousand rupees"),
    (5_200_000,   "hi-IN", "बावन हज़ार रुपये"),
    (50_000_000,  "en-IN", "five lakh rupees"),
    (55_000_000,  "hi-IN", "पाँच लाख पचास हज़ार रुपये"),
    (1_000_000_000, "en-IN", "one crore rupees"),
    (1_000_000_000, "hi-IN", "एक करोड़ रुपये"),
    (100, "en-IN", "one rupee"),
    (100, "hi-IN", "एक रुपया"),
])
def test_spoken_rupees(paise, lang, expected):
    assert spoken_rupees(paise, lang) == expected

def test_rejects_fractional_rupees_and_negatives():
    with pytest.raises(ValueError):
        spoken_rupees(150, "en-IN")
    with pytest.raises(ValueError):
        spoken_rupees(-100, "hi-IN")

def test_months():
    assert spoken_months(84, "en-IN") == "eighty-four months"
    assert spoken_months(84, "hi-IN") == "चौरासी महीने"
```
Run: `cd services/core && uv run pytest tests/verification/test_words.py -v` → FAIL.

- [ ] **Step 2: Implement** to make them pass. Pure functions, no I/O. Add a property test (Hypothesis is not installed; use a plain loop over 200 fixed amounts) that Hindi and English never return an empty string and never contain a digit.
- [ ] **Step 3: Commit** `feat(S11): spoken rupee and month words in Hindi and English`

---

### Task S11.2: Script templates

**Files:**
- Create: `services/core/app/verification/models.py`, `phrases.py`, `scripts.py`
- Test: `services/core/tests/verification/test_scripts.py`

**Interfaces:**
- Consumes `words.spoken_rupees`, `words.spoken_months`, `Recommendation`, `Candidate`.
- Produces in `models.py`:
```python
class TranscriptLine(BaseModel): speaker: Literal["agent","callee"]; text: str; t_start_s: float; t_end_s: float
class CallMeta(BaseModel):
    channel: Literal["gnani_outbound_call","gnani_browser_session","fake"]
    session_id: str; started_at: str; language: Literal["hi-IN","en-IN"]
    audio_sha256: str | None = None
class SessionResult(BaseModel): lines: list[TranscriptLine]; turn_split_index: int | None; meta: CallMeta   # turn 2 starts at this index
```
- Produces in `scripts.py`:
```python
def build_script(rec: Recommendation, cand: Candidate, *, lang, product_display_name: str,
                 manager_label: str, policyholder_label: str) -> str
CONFIRM_BACK: dict  # lang -> template with {heard}
QUESTION: dict      # lang -> the fixed final question (spec §3)
def confirm_back_text(heard: Literal["yes","no"], lang) -> str
```
- `manager_label` / `policyholder_label` are relationship labels ("aapki beti" / "your daughter"), taken from the household fixture's `relationship_to_manager`. Never a name.

Script content (spec §3), in this order: greeting (relationship-labelled) → the action in one phrase (`phrases.ACTION`: renew, si_change, migrate, port × 2 languages) → product display name → sum insured and yearly premium via `spoken_rupees` → the **top 2** `cand.verdict_reasons` as phrases → the top "survives" item (from `cand.continuity.credits_carried`; e.g. moratorium → "पहले से पूरी हो चुकी वेटिंग अवधि साथ जाएगी") → the top "resets" item (`cand.continuity.resets[0]`, if any) → the top counter-risk from `rec.counter_risks[0]` → `QUESTION[lang]`. `phrases.REASON_HI` maps reason **codes** (`FIXES_ROOM_CAP`, `KEEPS_MORATORIUM`, `RESETS_ON_ENHANCED_PORTION` and every code that appears in `fixtures/api/*.json` and `builders.py`) to Hindi phrases; an unknown code falls back to the English `text` and a test fails loudly if a fixture code has no Hindi phrase. English uses each item's own `text`.

Fixed sentences (verbatim, spec §3):
- Hindi question: `क्या आप इस बदलाव के लिए हाँ कहते हैं? कृपया हाँ या ना बोलिए।`
- English question: `Do you agree to this change? Please say yes or no.`
- Hindi confirm-back: `मैंने सुना: {heard}। क्या यह सही है?` with heard ∈ `हाँ` / `ना`; English `I heard: {heard}. Is that right?` with `yes` / `no`.

Length caps as a proxy for "under 45 seconds spoken": Hindi ≤ 540 characters, English ≤ 650 characters. (S11.9 measures real TTS duration.)

- [ ] **Step 1: Write the failing tests**

```python
from app.contracts import builders
from app.verification.scripts import build_script, confirm_back_text, QUESTION

def _rec_cand():
    rec = builders.recommendation_a()
    cand = next(c for c in rec.candidates if c.candidate_id == rec.chosen_candidate_id)
    return rec, cand

def test_script_has_premium_and_top_reason_and_question_hi():
    rec, cand = _rec_cand()
    s = build_script(rec, cand, lang="hi-IN", product_display_name="Super Star",
                     manager_label="आपकी बेटी", policyholder_label="आप")
    assert "बावन हज़ार" in s          # premium 52,000
    assert "दस लाख" in s              # sum insured 10 lakh
    assert QUESTION["hi-IN"] in s
    assert s.endswith(QUESTION["hi-IN"])
    assert len(s) <= 540

def test_script_english_uses_reason_text_and_is_short():
    rec, cand = _rec_cand()
    s = build_script(rec, cand, lang="en-IN", product_display_name="Super Star",
                     manager_label="your daughter", policyholder_label="you")
    assert cand.verdict_reasons[0].text in s
    assert "fifty-two thousand" in s
    assert len(s) <= 650

def test_script_contains_no_person_data():
    rec, cand = _rec_cand()
    for lang, m in (("hi-IN", "आपकी बेटी"), ("en-IN", "your daughter")):
        s = build_script(rec, cand, lang=lang, product_display_name="Super Star", manager_label=m, policyholder_label="you")
        assert "MEMBER_" not in s
        assert not any(ch.isdigit() for ch in s), "money and months must be spoken as words"

def test_every_fixture_reason_code_has_a_hindi_phrase():
    from app.verification.phrases import REASON_HI
    rec, _ = _rec_cand()
    codes = {r.code for c in rec.candidates for r in c.verdict_reasons} | {r.code for r in rec.counter_risks}
    assert codes <= set(REASON_HI)

def test_confirm_back_fixed_text():
    assert confirm_back_text("yes", "hi-IN") == "मैंने सुना: हाँ। क्या यह सही है?"
    assert confirm_back_text("no", "en-IN") == "I heard: no. Is that right?"
```
If the fixture's `premium_paise` is not 5,200,000 the assertion values change accordingly: compute the expected words from `words.spoken_rupees`, do not hard-code a stale number.

- [ ] **Step 2: Implement.** Also add `python -m app.verification.scripts --dump` (an `if __name__ == "__main__"` block) which writes `docs/demo/voice-script.md`: a header with the review checklist (native speaker reads Hindi aloud; confirm number words, "हाँ/ना" pronunciation, tone of respect "आप"), then the Hindi and English scripts for household A's chosen candidate, then the two confirm-back sentences. Run it once and commit the generated file.
- [ ] **Step 3: Commit** `feat(S11): deterministic Hindi and English voice scripts`

---

### Task S11.3: Keyword classifier

**Files:**
- Create: `services/core/app/verification/classify.py`
- Test: `services/core/tests/verification/test_classify.py`

**Interfaces:**
```python
Turn = Literal["yes", "no", "unclear", "silent"]
def classify_turn(lines: list[TranscriptLine]) -> Turn          # callee lines only; empty -> "silent"
def classify_call(turn1: list[TranscriptLine], turn2: list[TranscriptLine] | None) -> tuple[Outcome, float]
```
`Outcome` = `Literal["confirmed","declined","unclear","no_answer"]`.

Word lists (spec §5). Yes: haan, haa, ji haan, theek hai, sahi hai, manzoor, हाँ, हां, जी हाँ, ठीक है, सही है, मंज़ूर, yes, okay, ok, agree. No: nahi, na, mat karo, ruko, नहीं, ना, मत करो, रुको, no, don't, stop. Both kinds present → `unclear`. Nothing matched → `unclear`. No callee lines → `silent`.

Implementation gotchas (each needs a test):
1. **Normalise** with `unicodedata.normalize("NFD")`, then drop the nukta U+093C, map chandrabindu U+0901 to anusvara U+0902 (so हाँ == हां), lowercase, then NFC. `मंज़ूर` must match whether typed with a precomposed ज़ or ज + nukta.
2. **Tokenise on whitespace and strip punctuation explicitly** (`,.?!।"'` etc.). **Do not use `\w`/`\b`**: Python treats Devanagari vowel signs as non-word characters and will split "नहीं" into pieces.
3. **Match whole tokens or contiguous token sequences**, never substrings, so "na" does not fire inside "sunna" and "ना" does not fire inside "नानी".
4. "don't" must survive punctuation stripping (keep the apostrophe inside a token, and normalise the curly ’).
5. Latin matching is case-insensitive.

Call logic (ruling 3):

| turn 1 | turn 2 | outcome | confidence |
|---|---|---|---|
| silent | anything | no_answer | 0.0 |
| yes | yes | confirmed | 0.9 |
| no | yes | declined | 0.9 |
| yes | no / unclear / silent / None | unclear | 0.6 |
| no | no / unclear / silent / None | declined | 0.6 |
| unclear | anything | unclear | 0.6 |

- [ ] **Step 1: Write the failing tests** (all of these, each as its own test or a parametrize row):
  - "haan" → yes; "हाँ सही है" → yes; "हां" (anusvara variant) → yes; "जी हाँ" → yes; "मंज़ूर है" (both nukta encodings) → yes; "yes okay" → yes; "OK" → yes.
  - "nahi" → no; "नहीं अभी मत करो" → no; "रुको" → no; "don't do it" and "don’t" (curly) → no; "stop" → no.
  - "haan nahi" → unclear (both kinds); "shayad" → unclear; "" and no callee lines → silent; only agent lines → silent.
  - Regression for substring bugs: "sunna" → unclear (not no); "नानी" → unclear.
  - `classify_call`: spec §7 case 1: "haan" + "haan, sahi hai" → `("confirmed", 0.9)`; case 3: "haan" then "nahi" → `("unclear", 0.6)`; "nahi" + "haan sahi hai" → `("declined", 0.9)`; "nahi" + None → `("declined", 0.6)`; silent turn 1 → `("no_answer", 0.0)`; Devanagari case 5: "हाँ सही है" + "हाँ" → confirmed; "नहीं अभी मत करो" + "हाँ" → declined.
- [ ] **Step 2: Implement.** Keep word lists as module constants so a reader can diff them against the spec.
- [ ] **Step 3: Commit** `feat(S11): deterministic yes/no classifier for Hindi, Devanagari and English`

---

### Task S11.4: Ports, fake voice client, fixtures and the verification service

**Files:**
- Create: `ports.py`, `voice_client.py`, `service.py`; `fixtures/voice/*.json`
- Test: `services/core/tests/verification/test_service.py`

**Interfaces (ports.py):**
```python
class Masker(Protocol):        def mask(self, text: str) -> str
class EvidenceSink(Protocol):  def add(self, ev: Evidence) -> None;  def get(self, evidence_id: str) -> Evidence | None
class AuditSink(Protocol):     def append(self, household_id: str, type: str, summary: str, data: dict) -> None
class RawStore(Protocol):      def put(self, verification_id: str, raw: dict) -> str   # returns sha256 of the stored bytes
class TaskStore(Protocol):     def save(self, task: VerificationTask, record: dict | None = None) -> None; def get(self, verification_id: str) -> VerificationTask | None; def record(self, verification_id: str) -> dict | None
```
Ship in-memory fakes for all five, a `MapMasker({"<real name>": "MEMBER_02", ...})` (whole-token, case-insensitive replace; it stands in for S01 until that lands), and file-backed `LocalRawStore` (writes `data/voice/raw/<id>.json`) and `LocalTaskStore` (writes the masked attribution record to `data/voice/<id>.json`). Paths come from a `VOICE_DATA_DIR` env var defaulting to `data/voice`; tests pass `tmp_path`.

**voice_client.py:**
```python
class VoiceClient(Protocol):
    async def run(self, script: str, language: str) -> SessionResult: ...
class FakeVoiceClient:  # replays fixtures/voice/<scenario>.json; channel="fake"
    def __init__(self, scenario: str, fixtures_dir: Path = ...): ...
```
Fixture files (each `{"lines":[{speaker,text,t_start_s,t_end_s}...], "turn_split_index": N}`; `turn_split_index` is where turn 2 starts): `confirmed_hi.json` ("haan" / "haan, sahi hai"), `declined_hi.json` ("nahi" / "haan, sahi hai"), `unclear_hi.json` ("haan" / "nahi"), `no_answer.json` (agent lines only), `confirmed_devanagari.json` ("हाँ सही है" / "हाँ"), `declined_devanagari.json` ("नहीं अभी मत करो" / "हाँ"), `name_leak.json` (callee says a synthetic family name in turn 1, e.g. "haan, Meera ke liye theek hai", use a clearly synthetic name from `fixtures/households/household_a.json`).

**Interfaces (service.py):**
```python
class VerificationService:
    def __init__(self, *, masker, evidence, audit, raw, tasks, voice: VoiceClient | None): ...
    def request(self, rec: Recommendation, cand: Candidate, *, purpose, callee_member_token, language,
                relationship_labels: dict[str, str], product_display_name: str, simulated_counterparty: bool = True) -> VerificationTask
        # builds the script, saves status="pending", audits verification.requested (data: ids and channel, never the script text)
    def complete(self, verification_id: str, lines: list[TranscriptLine], turn_split_index: int | None, meta: CallMeta) -> VerificationTask
        # raw store -> mask each callee line -> classify_call -> Evidence -> attribution record -> task completed -> audit verification.completed
    async def run_with_client(self, verification_id: str) -> VerificationTask   # uses self.voice, for the fake channel
    def confirm_in_person(self, rec, cand, callee_member_token, confirmed_by_member_token) -> Evidence
        # source_type=user_input, method=human_entry, confidence=1.0, excerpt="Confirmed in person by the household manager"; audits verification.completed with data.channel="in_person"
```
Evidence built by `complete`: `id=new_id("ev")`, `source_type=household_communication`, `method=voice_transcript`, `excerpt` = the masked callee lines joined as `[<t_start_s>s] <text>` per line, `confidence` from the classifier, `captured_at=now_iso()`.

**Attribution record** (masked; what `transcript_ref` points to): `{verification_id, channel, session_id, started_at, language, callee_member_token, callee_label ("Father, policyholder"), script, lines:[masked callee lines with t_start_s/t_end_s, agent lines verbatim], raw_sha256, audio_sha256, simulated_counterparty, outcome, confidence, evidence_id}`. Agent lines are the fixed script and are already masked-by-construction; `assert_masked` the script with a simple check that it contains no `MEMBER_`-less real names (use the household fixture's real names as the deny-list in the test).

- [ ] **Step 1: Write the failing tests** (spec §7 items 1–6; each named after the spec item):
  1. `test_confirmed_creates_evidence_and_audit`: `confirmed_hi` → task `completed`, `outcome="confirmed"`, `confidence=0.9`, an `Evidence` with `source_type=household_communication` and `method=voice_transcript`, `evidence_id` set on the task, `transcript_ref` file exists, audit contains `verification.requested` then `verification.completed`.
  2. `test_declined_outcome`: `declined_hi` → `declined`. (The `POLICYHOLDER_NOT_CONFIRMED` raise is S06's job; here assert only that the task and evidence say `declined` and that `confidence < 0.8` does not apply, a decline at 0.9 is still `declined`.)
  3. `test_unclear_when_confirm_back_disagrees`: `unclear_hi` → `unclear`, confidence 0.6.
  4. `test_script_has_no_vault_values`: build the script for household A; none of the household fixture's real names/phone/policy numbers appear in it.
  5. `test_devanagari_outcomes`: `confirmed_devanagari` → confirmed, `declined_devanagari` → declined.
  6. `test_name_is_masked_before_storage`: `name_leak` with `MapMasker({"Meera": "MEMBER_03"})` → the Evidence excerpt and the attribution record contain `MEMBER_03` and not `Meera`; the raw store file contains the raw text (it is the private copy).
  7. `test_no_answer`: `no_answer` → `no_answer`, evidence still created (so the attempt is on record) with confidence 0.0.
  8. `test_attribution_record_fields`: every field listed above is present; `simulated_counterparty` is `True`; `raw_sha256` equals the sha256 of the raw file bytes.
  9. `test_confirm_in_person_evidence`: `source_type=user_input`, `method=human_entry`, confidence 1.0, audit event present.
  10. `test_task_validates_against_contract`: the completed task round-trips through `VerificationTask.model_validate`.
- [ ] **Step 2: Implement.** Keep `service.py` free of I/O other than through the ports.
- [ ] **Step 3: Commit** `feat(S11): verification service with masked evidence, attribution record and fake voice client`

---

### Task S11.5: Two-turn session engine (transport-agnostic)

**Files:**
- Create: `session.py`
- Test: `services/core/tests/verification/test_session.py`

**Interfaces:**
```python
class Speaker(Protocol):   async def speak(self, text: str, lang: str) -> float          # plays it, returns duration seconds
class Listener(Protocol):  async def listen(self, no_speech_timeout_s: float = 10.0, final_timeout_s: float = 8.0) -> list[TranscriptLine]   # [] on silence
class ScriptedSession:     # implements VoiceClient
    def __init__(self, speaker: Speaker, listener: Listener, *, channel, clock=time.monotonic): ...
    async def run(self, script: str, language: str) -> SessionResult
```
Flow: `speak(script)` → `listen()` = turn 1 → classify turn 1 alone; if `silent` or `unclear`, stop (no confirm-back, ruling 3/4) → else `speak(confirm_back_text("yes"|"no"))` → `listen()` = turn 2. Agent lines are recorded with cumulative timestamps from the durations `speak` returns; callee lines keep their own offsets shifted to the session clock. Return a `SessionResult` (merged lines, `turn_split_index`, meta).

- [ ] **Step 1: Write the failing tests** with a `FakeSpeaker` (records spoken texts, returns 3.0 s) and a `ScriptedListener` (pops pre-baked line lists):
  - yes then yes → spoke exactly [script, confirm-back "हाँ"], two callee turns, split index correct.
  - no then yes → confirm-back says "ना".
  - silence in turn 1 → confirm-back is **not** spoken; result classifies as `no_answer`.
  - unclear turn 1 → no confirm-back.
  - The 10 s no-speech timeout is passed through to the listener (assert the argument).
  - Agent line text equals the spoken text exactly (attribution: "the exact script that was spoken").
- [ ] **Step 2: Implement.** No network here. The engine must never `sleep` for real in tests (inject the clock).
- [ ] **Step 3: Commit** `feat(S11): transport-agnostic two-turn voice session engine`

---

### Task S11.6: Gnani TTS and STT clients (server side)

**Files:**
- Create: `gnani.py`
- Modify (shared, note in PR): `services/core/pyproject.toml` (`httpx` into runtime `dependencies`; `websockets` is already pulled by `uvicorn[standard]`, add it explicitly anyway), then `uv lock`.
- Test: `services/core/tests/verification/test_gnani.py`

Read `services/voice/spike/README.md` §2 (working samples) and §3 (limits) and `probe.py` / `stream_stt.py` before writing. Facts you rely on:
- Base `https://api.vachana.ai`; header `X-API-Key-ID` (WebSocket upgrade uses lowercase `x-api-key-id`); a normal `User-Agent` is mandatory.
- TTS REST `POST /api/v1/tts/inference`, body `{text, voice, model:"timbre-v2.5", language, speed, audio_config:{sample_rate:16000,num_channels:1,sample_width:2,encoding:"linear_pcm",container:"wav"}}`. Use `hi-IN` with Devanagari text (voice `Chitra`, from `VOICE_TTS_VOICE`); use `en-IN` for English. The returned WAV header carries `0xFFFFFFFF` sizes: derive duration from `(len(bytes) - 44) / 32000`, do not use Python's `wave` module.
- STT WebSocket `wss://api.vachana.ai/stt/v3/stream` with headers `x-api-key-id`, `lang_code`, `x-sample-rate: 16000`; send raw 16 kHz s16le PCM in 1024-byte frames; messages: `connected`, `speech_start`, then `transcript` `{text, audio_duration_ms, is_final, ...}`. Use the default `verbatim` format (do not enable ITN).

**Interfaces:**
```python
class GnaniTTS:
    def __init__(self, api_key: str, *, voice="Chitra", min_gap_s=1.2, http: httpx.AsyncClient | None = None, sleep=asyncio.sleep, clock=time.monotonic)
    async def synth(self, text: str, lang: str) -> tuple[bytes, float]     # wav bytes, duration seconds; caches identical (text, lang)
class GnaniSTTStream:
    def __init__(self, api_key: str, lang: str, *, connect=websockets.connect)
    async def __aenter__/__aexit__
    async def feed(self, pcm: bytes) -> None                              # re-frames into 1024-byte chunks
    async def next_event(self, timeout_s: float) -> dict | None           # parsed JSON message or None on timeout
```
Behaviour: enforce `min_gap_s` between HTTP calls (injected clock/sleep, so tests never really wait); on HTTP 429 back off (1 s, 2 s, 4 s) and retry up to 3 times, then raise `VoiceRateLimited`; other non-200 → `VoiceProviderError(status, error_type)` with **no request body or key in the message**; the API key is never logged and never in an exception message.

- [ ] **Step 1: Write the failing tests** using `httpx.MockTransport` and a fake `connect`:
  - request has `X-API-Key-ID`, a non-default `User-Agent`, and the body shape above; Hindi text goes to `language:"hi-IN"`.
  - duration from a fabricated WAV header (0xFFFFFFFF sizes) + 64,000 bytes = 2.0 s.
  - two rapid calls: the second `sleep` is called with ≥ 1.1 s (gap enforcement).
  - 429, 429, 200 → succeeds after two backoffs; 429 ×4 → `VoiceRateLimited`; 401 → `VoiceProviderError` whose `str()` does not contain the key.
  - cache: same text twice → one HTTP call.
  - STT: 2,500 bytes fed → frames of 1024, 1024, 452 bytes; the connect call received `x-api-key-id` and `lang_code` headers; `next_event` returns parsed `transcript` JSON.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Commit** `feat(S11): Gnani TTS and STT clients with pacing, backoff and no key leakage`

---

### Task S11.7: REST routes, WebSocket bridge and the in-person fallback

**Files:**
- Create: `router.py`
- Modify (shared, one line, note in PR): `services/core/app/main.py` → `app.include_router(verification_router)`; `.env.example` (names only).
- Test: `services/core/tests/verification/test_router.py`

**REST (spec §2):**
- `POST /api/verifications` body `{household_id, recommendation_id, candidate_id, purpose:"household_confirmation", callee_member_token, language}` → `VerificationTask`. Recommendation and household come from a `VerificationContext` dependency (`get_recommendation(id)`, `get_household(id)`) that defaults to the fixture household A / `builders.recommendation_a()` so the router works before S08 exists; S08 later swaps the provider. Channel from `VOICE_CHANNEL` (`fake` default, or `gnani_browser_session`). With `fake`, the route also runs `run_with_client` (scenario from `VOICE_FAKE_SCENARIO`, default `confirmed_hi`) and returns the completed task. With `gnani_browser_session`, it returns `pending` and the browser session (below) completes it.
- `GET /api/verifications/{id}` → `{task: VerificationTask, record: <attribution record or null>}`.
- `POST /api/verifications/{id}/in-person` body `{confirmed_by_member_token}` → the created `user_input` `Evidence` (the S09 "confirmed in person" checkbox). Errors use the shared envelope `{"error":{"code","message","details"}}`; unknown id → 404 `VERIFICATION_NOT_FOUND`.

**WebSocket bridge `GET /ws/verifications/{id}/session`** (browser ⇄ server; server holds the Gnani key):

| direction | message | meaning |
|---|---|---|
| server → browser | JSON `{"type":"play","turn":1,"mime":"audio/wav","duration_s":n}` then one binary frame with the WAV | play this; the browser sends `{"type":"played"}` when playback ends |
| server → browser | JSON `{"type":"listening","turn":n}` | start streaming mic audio now |
| browser → server | binary frames, 16 kHz mono s16le | mic PCM, forwarded to `GnaniSTTStream.feed` |
| server → browser | JSON `{"type":"heard","turn":n,"text":"..."}` | live caption (masked text only) |
| server → browser | JSON `{"type":"done","outcome":"...","confidence":x}` | finished; task is completed |
| server → browser | JSON `{"type":"error","code":"..."}` | provider or mic error; UI shows the fallback |

A `BrowserSpeaker` and `BrowserListener` implement `Speaker`/`Listener` over this socket and feed `ScriptedSession`. **Echo guard (important):** the server sends `listening` only after the browser's `played`, and the browser must not stream mic frames before `listening`; otherwise the mic hears the TTS through the speakers and STT transcribes the agent's own sentence. Turn 1 no-speech timer (10 s) starts at `listening`. On any exception, close the socket, mark the task `failed`, audit nothing sensitive.

- [ ] **Step 1: Write the failing tests** with FastAPI `TestClient` (REST, and `client.websocket_connect` for the bridge using a fake TTS returning a tiny WAV and a fake STT that emits scripted transcripts):
  - fake channel: `POST /api/verifications` → 200, `status="completed"`, `outcome="confirmed"`, `simulated_counterparty=true`, `channel="fake"`; body validates against the `VerificationTask` schema.
  - `VOICE_FAKE_SCENARIO=declined_hi` → `declined`.
  - `GET /api/verifications/{id}` returns the record with `script` and masked lines.
  - unknown id → 404 with the error envelope.
  - `/in-person` → `Evidence` with `source_type="user_input"`.
  - WebSocket happy path: message order is `play`(turn 1) → `listening` → `heard` → `play`(turn 2) → `listening` → `heard` → `done{outcome:"confirmed"}`; **mic frames sent before `listening` are ignored** (echo guard test); STT provider error → an `error` message and a `failed` task.
  - **No key leakage:** no response body or WebSocket message contains the value of `GNANI_API_KEY` (set a sentinel in the test env).
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Commit** `feat(S11): verification routes, browser WebSocket bridge and in-person fallback`

---

### Task S11.8: Browser module and standalone demo page

**Files:**
- Create: `services/voice/browser/voice-session.js`, `services/voice/browser/pcm-worklet.js`, `services/voice/browser/demo.html`, `services/voice/README.md`
- Test: `services/voice/browser/pcm.test.mjs` (Node `--test`, pure functions only) wired as `node --test services/voice/browser` from the package script if `pnpm test` does not already pick it up (do not add a framework).

`pcm-worklet.js`: an `AudioWorkletProcessor` that takes the device sample rate (usually 44.1/48 kHz) float32 input and outputs 16 kHz mono signed-16-bit little-endian frames of exactly 1024 bytes (512 samples). Keep the downsample/framing logic in a pure exported function (`downsampleTo16k(float32, inRate)`, `frame1024(int16Chunks)`) so it is unit-testable in Node without a browser.

`voice-session.js` exports `mountVoiceSession({ wsUrl, onCaption, onDone, onError })`:
1. `getUserMedia({audio:{echoCancellation:true, noiseSuppression:true, channelCount:1}})`; on denial call `onError({code:"MIC_DENIED"})` so the UI can show the in-person fallback.
2. Open the WebSocket; on JSON `play` + next binary frame, decode with `AudioContext.decodeAudioData` (the WAV header has `0xFFFFFFFF` sizes: if decode fails, patch the two size fields in the ArrayBuffer to the real lengths and retry), play it, then send `{"type":"played"}`.
3. On `listening`, start forwarding worklet frames as binary WS messages; stop forwarding on the next `play` or `done`.
4. Surface `heard` to `onCaption`, `done` to `onDone`, `error` to `onError`. Label in the UI: "Simulated policyholder (teammate)".

`demo.html`: a single page with a Start button that `POST`s `/api/verifications` (with `VOICE_CHANNEL=gnani_browser_session`), then calls `mountVoiceSession`, and shows captions and the outcome. Served by opening the file through `python -m http.server` in that folder; CORS for `localhost` origins is enabled on the core app **only when `VOICE_DEV_CORS=1`** (add that to the router module, not `main.py`).

- [ ] **Step 1: Write the failing tests** for the pure functions: 48 kHz → 16 kHz sample count is exactly one third; a full-scale +1.0 sample clips to 32767 and −1.0 to −32768; `frame1024` emits only full 1024-byte frames and carries the remainder to the next call.
- [ ] **Step 2: Implement** the module and page. `services/voice/README.md`: the exact two commands to start the core and the demo page, the microphone permission note (Chrome needs `localhost` or HTTPS), and the manual checklist from Task S11.9.
- [ ] **Step 3: Commit** `feat(S11): browser mic and playback module with a standalone demo page`

---

### Task S11.9: Live smoke, script sign-off and demo readiness

**Files:**
- Create: `services/core/app/verification/smoke.py`
- Update: `docs/demo/voice-script.md` (regenerate with `--dump` if templates changed)

`python -m app.verification.smoke tts-stt` (needs `GNANI_API_KEY` in `.env`; skip with a clear message otherwise): builds the household A Hindi script, synthesises it with `GnaniTTS`, prints the duration and **fails if it exceeds 45 s**, then feeds the returned WAV bytes (skip the 44-byte header) into `GnaniSTTStream` and prints the transcript, and runs `classify_turn` on a synthesised "हाँ, सही है" round trip. Writes artifacts to gitignored `data/voice/smoke/`. Prints no key.

- [ ] **Step 1:** Run the smoke once with the real key; paste the measured durations and transcript (no key, no audio) into the PR description.
- [ ] **Step 2 (manual, human):** with a teammate on a microphone, run the demo page end to end three times: yes/yes, no/yes, and silence. Record the results in the PR. Confirm the echo guard works on laptop speakers (the transcript must not contain the agent's own sentence).
- [ ] **Step 3 (human, tracked in `tasks/todo.md`):** a native Hindi speaker reads `docs/demo/voice-script.md` aloud and marks corrections; apply them to `words.py` / `phrases.py` / `scripts.py` and tests. Deadline Oct 3.
- [ ] **Step 4: Commit** `feat(S11): live TTS to STT smoke check and regenerated voice script`

---

### Task S11.10 (stretch, only if S11.1–S11.9 are done and reviewed): `pause_notice`

Spec §2's optional second touchpoint: when the gate pauses, speak "बीमा कंपनी ने भुगतान से पहले शर्तें बदल दीं। हमने भुगतान नहीं किया। आपकी बेटी आपसे दोबारा पूछेगी।" (and English), informational only, no outcome required. Add `purpose="pause_notice"` handling to `service.request` and `scripts.build_pause_notice`; the session engine speaks the script and does **not** listen. Test: the fake session records one `speak` and zero `listen` calls, the task completes with `outcome=None`.

---

## Acceptance mapping (spec §7 → tests)

| Spec §7 item | Test |
|---|---|
| 1 confirmed, evidence, audit | `test_confirmed_creates_evidence_and_audit` |
| 2 declined | `test_declined_outcome` (the `POLICYHOLDER_NOT_CONFIRMED` raise is S06's; not built here) |
| 3 disagree → unclear | `test_unclear_when_confirm_back_disagrees` |
| 4 script has no vault values, has premium and top reason | `test_script_has_no_vault_values`, `test_script_has_premium_and_top_reason_and_question_hi` |
| 5 Devanagari | `test_devanagari_outcomes`, classifier tests |
| 6 name masked | `test_name_is_masked_before_storage` |
| 6b evidence drawer chip | **Out of scope** (S09 UI). This section provides the data via `GET /api/verifications/{id}` |
| 7 spike deliverable | Done already: `services/voice/spike/README.md` |

## Do not build (spec §8, restated)

Calling insurers or anyone else; taking payment details, OTPs or medical disclosures by voice; free-form conversation or an LLM persona; resolving `unknowns` (for example `BONUS_TRANSFER_TERMS`) by voice; a Hindi UI; storing call audio in git. Also not in this section: the approval screen, the evidence drawer and the scene 7 UI (S09), and the gate's `POLICYHOLDER_NOT_CONFIRMED` logic (S06).

## Definition of done (for the PR)

`make test` and `make contracts-check` green; every acceptance mapping row has a passing test; the live smoke numbers are in the PR description; the manual three-run result is recorded; `git grep` finds no key, phone number or captured API response; the PR description lists the three shared-file edits and rulings 2, 3 and 5.
