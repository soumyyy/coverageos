# Gnani doc answers (2026-09-21)

Sources: https://docs.gnani.ai (index https://docs.gnani.ai/llms.txt, pages marked "Last verified 5 August 2026"), gnani.ai marketing/privacy pages. Markers: DOCUMENTED / INFERRED / NOT IN DOCS. Consistent with `services/voice/spike/README.md` (no contradictions; one addition noted in Q3).

## 1. Platform API key (agents / conversations scopes)
- Scopes exist: keys are "scoped by permission": `agents` -> `/v1/agents/*`, `conversations` -> `/v1/conversations/*`; 401 invalid key, 403 valid key without permission. DOCUMENTED. https://docs.gnani.ai/Platform/platform-introduction.md
- How to obtain one, lead time, role requirement: NOT IN DOCS. The intro never says where Platform keys are generated. Speech keys are "generated from the Gnani API dashboard" (https://docs.gnani.ai/api/introduction/introduction.md); Hugging Face card says "Sign up at gnani.ai or email speechstack@gnani.ai" (https://huggingface.co/gnani-ai/vachana). That is the Speech key path only.
- Role hints: Trigger Call says "For some API key types (e.g. Developer role), environment=development must be passed explicitly" (https://docs.gnani.ai/Platform/Trigger_Call.md); QA-role keys get 403 on create/update (https://docs.gnani.ai/Platform/Error_Reference.md). So keys are tied to a console user with Developer/QA/Org Admin role. INFERRED that the key is minted from the Agent Builder console (app.inya.ai) for that user.
- Organizations are not self-serve: "Organizations are not created through the UI... contact us" (https://docs.gnani.ai/F02_Org.md). Personal workspace exists for solo users. DOCUMENTED.
- Ask Gnani: where to generate the Platform key, and whether the Speech key can be upgraded.

## 2. Fixed verbatim script / fixed yes-no without LLM generation
- `greetingMessage`: "Opening message spoken at the start of each call"; `endMessage`: "Closing message spoken before the call ends" (https://docs.gnani.ai/Platform/Update_Agent.md). Console wording: "Greeting Message: Set the exact message your agent says at the start of the call" (https://docs.gnani.ai/A02_Agent.md). DOCUMENTED: greeting and end are fixed text (greeting supports `{{variables}}`; end message does not, per https://docs.gnani.ai/B04_Dynamic_Variables.md).
- Dynamic greeting: your API returns the exact greeting text per call (`hasDynamicGreeting`, response `additional_info.inya_data.text`); 10 s timeout; returning 400 blocks the call (B04 page). DOCUMENTED. Useful: our server can supply the verbatim script per call.
- The middle of the call is LLM-driven: `systemPrompt`, `llmParams{model,temperature 0-1,maxTokens}`; temperature low = "sticking strictly to the knowledge base". FAQ pairs (max 100/agent) are "matched before the LLM generates an answer". DOCUMENTED.
- No fixed-message/"say" node, no flow or IVR canvas, no switch to disable generative replies found in the index or these pages. NOT IN DOCS. (Marketing blog mentions a "visual builder" with conversation flows, https://www.gnani.ai/resources/blogs/inya-ai-a-deep-dive-into-no-code-ai-agents-and-agentic-ai; the docs index has no page for it. Agent Chaining, https://docs.gnani.ai/M05_Chains.md, was not read.)
- DTMF: yes. Toggle `enableDtmf` plus a prompt signal `| DTMF[XX][YY]` (XX digits, YY seconds), docs examples are `DTMF1010` (10-digit phone) and `DTMF0610` (6-digit pincode). Prompt-driven, not a standalone node. DOCUMENTED. https://docs.gnani.ai/B01_DTMF.md
- Verdict: greeting + end are deterministic; a fixed yes/no question inside the call needs a prompt instruction (INFERRED, LLM still in loop). Option B (our own TTS + STT) remains the only fully LLM-free path.

## 3. Number whitelisting for outbound
- Process (console): Phone Numbers -> Whitelisted -> Add Number (friendly name) -> OTP sent to the phone -> enter OTP -> Verify; number then appears in Test -> Trigger Agent Call dropdown. DOCUMENTED. https://docs.gnani.ai/A04_Whitelisting.md
- API: non-whitelisted number returns 400 "Phone number is not registered for outbound calls"; "Contact your Inya account manager to register numbers for outbound calling." DOCUMENTED. https://docs.gnani.ai/Platform/Trigger_Call.md (addition to the spike: registration may also go through the account manager, not only the OTP console).
- Count limit, per-call cap, daily cap, OTP expiry/retries: NOT IN DOCS.
- Endpoint is "primarily used for testing"; "Do not use this endpoint in production for large-scale campaigns." Caller ID shown: NOT IN DOCS.

## 4. Rate limits / quotas
- Speech APIs REST/TTS: only "429 Rate limit exceeded" ("slow down or contact support to increase limits"). No numbers. DOCUMENTED existence; numbers NOT IN DOCS. https://docs.gnani.ai/api/STT/speech-to-text.md , https://docs.gnani.ai/api/TTS/tts-inference.md
- Platform API: 429 "request rate limit has been exceeded". No numbers. https://docs.gnani.ai/Platform/Error_Reference.md
- Published hard limits that do exist: STT REST 60 s/clip (ideal <=30 s); Batch STT poll >= 60 s per job, <1 h/file, 10 files/call, 80 MB per request (https://docs.gnani.ai/vachana/STT/stt-batch, mirrored at https://docs.inya.ai/vachana/STT/stt-batch); call-analytics guide lists 10 MB/file, 100 files/job, 10 s poll (https://docs.gnani.ai/api/use-cases/call-analytics.md) (the two batch pages disagree; the docs have two batch API generations). Agent: up to 3 languages, 100 FAQs, 100 custom-vocab phrases.
- Plan tiers / quotas: NOT IN DOCS. Our observed 2-burst-then-429 stays undocumented.

## 5. Browser audio
- `/stt/v3` REST formats: "WAV, MP3, OGG, FLAC, AAC, M4A", max 60 s. WebM is not listed (spike measured 400). DOCUMENTED. https://docs.gnani.ai/api/STT/speech-to-text.md ; Opus appears only for Batch ("AAC, WAV, FLAC, ALAC, OGG (Vorbis), Opus", https://docs.gnani.ai/vachana/STT/stt-batch) and spike saw ogg/Opus accepted on REST. WebM/Opus support roadmap: NOT IN DOCS.
- WebSocket: "All audio must be sent as raw PCM binary frames ... No container format is accepted", s16le mono, 1024-byte frames at real-time cadence; `x-sample-rate` 8000/16000/44100/48000 ("48000: Browser getUserMedia default"; server resamples). DOCUMENTED. https://docs.gnani.ai/api/STT/stt-websocket.md
- Auth is via WebSocket upgrade headers ("All configuration is passed as WebSocket upgrade headers"); query-param/subprotocol auth not mentioned. Browsers cannot set custom upgrade headers, so INFERRED: server relay required (matches spike).
- JS/browser SDK: only a Python SDK `gnani-vachana` (pip, Python 3.10+) plus LiveKit and Pipecat plugins (https://docs.gnani.ai/livekit/introduction.md, https://docs.gnani.ai/pipecat/introduction.md). No JS SDK found. NOT IN DOCS.
- Voice widget: the "Chat Widget"/Chat SDK is text chat (header/body/message styles, `allowedOrigins`; https://docs.gnani.ai/Platform/Get_Chat_SDK_Config.md). No embeddable voice widget documented. NOT IN DOCS.
- Browser test link: "Test -> Web-based (Voice)... Generate Shareable Link (valid for five minutes, no login required)". Console feature, not an embed or API. DOCUMENTED. https://docs.gnani.ai/A03_Testing.md . Whether it is server-relayed: NOT IN DOCS.
- TTS output: wav, raw PCM, mp3, ogg (Opus), mulaw, alaw; 8-48 kHz. https://docs.gnani.ai/api/TTS/tts-inference.md (ogg/Opus over WS arrives as one chunk after synthesis).

## 6. Data retention / residency / DPDP
- Speech APIs (STT/TTS) retention of audio or transcripts: NOT IN DOCS (no statement in the API docs). Batch transcript URLs expire after 1 h (https://docs.gnani.ai/api/use-cases/call-analytics.md), which is link expiry, not deletion.
- Agent conversations: logs keep "Recording and Transcript" (https://docs.gnani.ai/E01_Conversational_Logs.md); `/audio` 404 message lists "recording disabled" so recording is configurable (https://docs.gnani.ai/Platform/Error_Reference.md). Retention duration and deletion API: NOT IN DOCS.
- Privacy policy (https://www.gnani.ai/privacy): personal information "retained till such time required for the Purpose or required under applicable law, whichever is later"; deletion by emailing speechsupport@gnani.ai, with backup latency and legal-retention caveats. DOCUMENTED (website/account data; not specific to API audio).
- Residency/deployment: cloud, private cloud, on-prem, air-gapped; "No customer voice data is used for model training without explicit agreement"; SOC 2, ISO 27001, GDPR, HIPAA, PCI-DSS claimed (https://www.gnani.ai/about-us). Agent regions via `Get Regions` (region `asia` in examples; India-specific residency for hosted API NOT IN DOCS).
- DPDP: only a marketing blog claims Inya.ai "adheres to ... India's DPDP Act", "You can define how long data is stored" and retains no PII "unless explicitly configured" (https://www.gnani.ai/resources/blogs/how-do-you-handle-data-privacy-in-generative-ai-solutions). Marketing claim, not contractual. Another Gnani blog itself says voiceprints are DPDP biometric data and to confirm with legal.
- Consent: docs only say "Ensure you have proper consent and comply with local telecommunications regulations" (Trigger_Call.md). No consent tooling.

## 7. Languages and local/edge models
- STT (Prisma v2.5, 10): bn-IN, en-IN, gu-IN, hi-IN, kn-IN, ml-IN, mr-IN, pa-IN, ta-IN, te-IN. Batch lacks gu and pa. DOCUMENTED. https://docs.gnani.ai/api/STT/speech-to-text.md
- TTS (Timbre v2.5): same 10 plus `hi-en` Hinglish and `auto`. DOCUMENTED. https://docs.gnani.ai/api/TTS/tts-inference.md
- Agent Builder `Get Languages` example shows only en-IN, hi-IN, ta-IN, te-IN, kn-IN ("grows over time", max 3 per agent). https://docs.gnani.ai/Platform/Get_Languages.md
- Local/edge (all outside docs.gnani.ai API docs, i.e. enterprise/marketing claims):
  - Prisma v2.5 "supports cloud, hybrid, and fully on-premise deployments... air-gapped" via enterprise team. https://www.gnani.ai/speech-to-text-api
  - Aion v3.2 agentic model "Runs on-premise and at the edge"; Evon v2.0 deployable on cloud/private cloud/on-prem/air-gapped; Warp v2 5B speech-to-speech. https://www.gnani.ai/models
  - Artha sovereign stack: Evon, Prisma, Timbre, Plexus "open weights on a single node" in your own DC/VPC. https://www.gnani.ai/artha-sovereign-ai
  - Blog on SLMs at the edge (generic, "typically 1M-10B params"): https://www.gnani.ai/resources/blogs/how-do-slms-stay-efficient-at-the-edge-without-losing-accuracy
  - Research paper on on-device adaptation names Whisper Small, not a Gnani product: https://www.gnani.ai/resources/research/the-rural-india-asr-problem-engineering-speech-recognition-for-background-noise
- Verdict on "local AI models for accessibility": Gnani sells enterprise on-prem/edge deployments (Prisma, Timbre, Aion, Artha). No downloadable small model, on-device app, or accessibility product found. The HF repo `gnani-ai/vachana` says "All inference happens on Gnani's servers - no model weights". So: on-prem = DOCUMENTED (marketing, sales-gated); free/local small model for accessibility = NOT FOUND.
- Naming: Vachana = the API host/brand (api.vachana.ai; Vachana STT foundation model launched Jul 2026); Inya = Agent Builder/platform (api.inya.ai); Prisma = STT; Timbre = TTS.

## 8. Free credits / free tier / live demo
- Docs: no free tier, credits, pricing, or ToS page in docs.gnani.ai. NOT IN DOCS.
- Vachana STT launch blog: "Early adopters receive one hundred thousand free minutes... (Valid till Jan 12)"; available via "enterprise API access" for "benchmarking". https://www.gnani.ai/resources/blogs/gnani-ai-launches-vachana-stt-a-foundational-indic-speech-to-text-model-trained-on-one-million-hours-under-the-indiaai-mission (page dated 2026-07-03; the year of "Jan 12" is not stated, so it may already be expired or apply to a different cohort: INFERRED, verify).
- Spike README cites older material that free access is for testing and a commercial licence is needed for production (https://github.com/gnani-ai/text-to-speech; https://www.gnani.ai/text-to-speech-api). I did not re-find that wording on the current TTS page.
- Inya: pricing is custom ("contact us"); Webex listing mentions a free trial (https://apphub.webex.com/applications/inya-gnani). Whether a free key may power a live investor demo on 10 Oct: NOT IN DOCS; needs written confirmation from Gnani.
- https://www.gnani.ai/terms returned not found; ToS URL unknown.

## Unanswered by docs (ask Gnani)
1. How to get a Platform key (agents/conversations), lead time, role.
2. LLM-free fixed-question/say node or flow builder (none documented; greeting/end only).
3. Whitelist count, per-call/daily caps, OTP expiry, caller ID.
4. Any numeric rate limits or plan tiers, Speech or Platform.
5. WebM/Opus on /stt/v3, JS SDK, browser voice embed, query-param WS auth.
6. Audio/transcript retention for Speech API and agent calls, deletion API, India residency, DPDP terms.
7. Downloadable/local small model (only sales-gated on-prem exists).
8. Free-tier terms and permission for a live demo.
