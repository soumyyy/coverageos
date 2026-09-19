# S11.1 Gnani access spike

Date: 2026-09-19. Spec: `docs/specs/sections/S11-gnani-verification.md` (R1). Everything below was checked either against Gnani's official docs (https://docs.gnani.ai) or with real calls using our key. Claims not confirmed by either are marked **UNVERIFIED**. No phone call was placed. The key is never printed or stored; all samples are redacted.

Reproduce: `python3 services/voice/spike/probe.py --env-file <path-to>/.env all` (stdlib only) and, for realtime STT, `uv run --no-project --with websockets python3 services/voice/spike/stream_stt.py --env-file <.env> <wav>`. Artifacts go to `data/voice/spike/` (gitignored).

## TL;DR

| Question | Answer |
|---|---|
| (a) Outbound call via voice agent with our key? | **Not with this key.** The call API exists (`POST /v1/agents/{botId}/trigger_call` on `api.inya.ai`) but our key gets `401 Invalid API key` there. Our key is a Speech API key (`api.vachana.ai`) only. Even with a Platform key, calls go only to **whitelisted (OTP-verified) numbers**, dev environment. |
| (b) Hindi / Hinglish | TTS and STT both work for Hindi (`hi-IN`), English (`en-IN`) and Hinglish (TTS `hi-en`, voice Poorvi). Verified live. |
| (c) Transcripts / recordings | For our Speech key: we get transcripts ourselves (STT response or WebSocket events). For agent calls (Platform API): `conversations/{id}/stats` (transcript) and `/audio` (MP3), plus a post-call webhook. The latter is UNVERIFIED with our key. |
| (d) Auth, base URLs, limits, streaming | See section 4. |
| Recommendation | **Option B** (browser session with Gnani TTS + STT). Ask Gnani for a Platform key and a whitelisted number to keep option A as a stretch. |

## 1. Sources

| Claim | Source |
|---|---|
| Speech APIs base URL `https://api.vachana.ai`, header `X-API-Key-ID`, keys generated at app.gnani.ai/voice, 401 on bad key | https://docs.gnani.ai/api/introduction/introduction.md |
| STT REST `POST /stt/v3`, multipart, 60 s max, formats, 10 languages, `format=verbatim\|transcribe` | https://docs.gnani.ai/api/STT/speech-to-text.md |
| STT realtime `wss://api.vachana.ai/stt/v3/stream`, headers `x-api-key-id`, `lang_code`, `x-sample-rate`, raw PCM 1024-byte frames | https://docs.gnani.ai/api/STT/stt-websocket.md |
| STT batch jobs (async, long/multi file) | https://docs.gnani.ai/api/STTBatch/Introduction.md |
| TTS REST `POST /api/v1/tts/inference`, SSE `/api/v1/tts/sse`, WS `wss://api.vachana.ai/api/v1/tts`, model `timbre-v2.5`, `hi-en` | https://docs.gnani.ai/api/TTS/tts-inference.md , https://docs.gnani.ai/api/TTS/tts-sse.md , https://docs.gnani.ai/api/TTS/tts-websocket.md |
| 42 voices; Hindi voices (Nalini, Chitra, Yashvi, Vikrant, ...); Hinglish voice Poorvi | https://docs.gnani.ai/api/TTS/available-voices.md |
| TTS auto-normalises numbers/currency (spoken "lakh" forms); `hinglish` is not a valid `language` value, use `hi-en` | https://docs.gnani.ai/api/TTS/tts-input-formating.md |
| Agent Builder Platform API: base `https://api.inya.ai/platform`, header `x-api-key`, per-permission keys (`agents`, `conversations`) | https://docs.gnani.ai/Platform/platform-introduction.md |
| Outbound call `POST /v1/agents/{botId}/trigger_call?environment=development`; whitelisted numbers only; "for testing, not large-scale campaigns" | https://docs.gnani.ai/Platform/Trigger_Call.md |
| Whitelisting numbers via console with OTP verification | https://docs.gnani.ai/A04_Whitelisting.md |
| Transcript + disposition: `GET /v1/conversations/{id}/stats`; logs: `POST /v1/conversations/logs`; recording: `GET /v1/conversations/{id}/audio` (audio/mpeg) | https://docs.gnani.ai/Platform/Get_Conversation_Stats.md , https://docs.gnani.ai/Platform/Get_Conversation_Logs.md , https://docs.gnani.ai/Platform/Stream_Conversation_Audio.md |
| Post-call webhook (`hasPostCallTrigger`, `postCallTriggerAPIConfig`) with full transcript | https://docs.gnani.ai/Platform/Update_Agent.md#post-call-webhook |
| Browser voice test with a 5-minute shareable link (console feature) | https://docs.gnani.ai/A03_Testing.md |
| Rate limit: HTTP 429 exists; **no numbers published** | https://docs.gnani.ai/Platform/Error_Reference.md |
| Doc index | https://docs.gnani.ai/llms.txt |
| Free access is for testing, commercial licence needed for production | https://github.com/gnani-ai/text-to-speech (older README) and https://www.gnani.ai/text-to-speech-api |

## 2. Working samples (secrets redacted)

Note: Cloudflare in front of `api.vachana.ai` returns `403 error code: 1010` for the default `Python-urllib` User-Agent. Send any normal User-Agent (curl works as-is).

### TTS (REST), Hindi

```bash
curl -X POST https://api.vachana.ai/api/v1/tts/inference \
  -H 'Content-Type: application/json' -H 'X-API-Key-ID: <REDACTED_GNANI_API_KEY>' \
  -d '{"text":"नमस्ते. क्या आप इस बदलाव के लिए हाँ कहते हैं? कृपया हाँ या ना बोलिए.",
       "voice":"Chitra","model":"timbre-v2.5","language":"hi-IN","speed":1.0,
       "audio_config":{"sample_rate":16000,"num_channels":1,"sample_width":2,"encoding":"linear_pcm","container":"wav"}}' \
  --output q_hi.wav
# 200 audio/wav, ~4.5 s of audio, ~140 KB
```

Gotcha: the WAV header carries `0xFFFFFFFF` in the RIFF and data sizes (streaming header). ffmpeg and browsers cope; Python's `wave` module does not. Derive duration from byte count.

The romanised sentence from the spec ("Namaste. Kya aap is badlaav ke liye haan kehte hain? ...") also synthesises with `hi-IN` (Chitra) and with `hi-en` (Poorvi). Which pronunciation is better was not judged by a native speaker (**UNVERIFIED**; needs the S11 native-speaker read-back). Prefer Devanagari text for `hi-IN`.

### TTS (SSE)

Same body to `POST /api/v1/tts/sse`. Observed events: `start`, then ~35 `chunk` events (`{"chunk_index":n,"audio":"<base64>","is_final":false}`), then `complete`. The concatenated payload is one WAV.

### STT (REST)

```bash
curl -X POST https://api.vachana.ai/stt/v3 -H 'X-API-Key-ID: <REDACTED_GNANI_API_KEY>' \
  -F audio_file='@q_hi.wav' -F language_code=hi-IN -F format=verbatim
```
```json
{"success": true, "request_id": "01a0b646-dedf-726b-8105-e53dc7f9b3b5",
 "transcript": "नमस्ते क्या आप इस बदलाव के लिए हाँ कहते हैं कृपया हाँ या ना बोलिए",
 "model": "gnani-prisma-v2.5", "processing_time": 0.35, "end_to_end_latency": 0.35}
```
Unsupported format error shape: `{"success":false,"error":{"type":"UNSUPPORTED_AUDIO_FORMAT","message":"... Supported formats: flac, m4a, aac, wav, mp3, ogg"}}`.

### STT (realtime WebSocket), `stream_stt.py`

Headers `x-api-key-id`, `lang_code: hi-IN`, `x-sample-rate: 16000`. Server messages seen, in order: `connected` (echoes config, `partials_enabled:false`), `speech_start`, `transcript`:

```json
{"type":"transcript","text":"हाँ सही है","audio_duration_ms":1632.0,"is_final":true,"latency":203,"output":{"literal":"हाँ सही है"}}
```

### Outbound call (documented only, NOT invoked)

```bash
curl -X POST "https://api.inya.ai/platform/v1/agents/<botId>/trigger_call?environment=development" \
  -H "x-api-key: <REDACTED_PLATFORM_KEY>" -H "Content-Type: application/json" \
  -d '{"phone":"<DEMO_CALLEE_PHONE without +91>","countryCode":"+91","name":"Simulated policyholder","clientReferenceId":"<verification_id>"}'
```
Then: `POST /v1/conversations/logs` (filter by `clientReferenceId`/`searchTerm`) to get `conversationId`; `GET /v1/conversations/{id}/stats` for `callStatus`, `overallCallDisposition`, and `utteranceAnalytics[]` (`role`, `content`, `timestamp`, `detectedLanguage`); `GET /v1/conversations/{id}/audio` for the MP3. Or set `hasPostCallTrigger` and receive the same payload at our webhook (needs a public HTTPS URL, which is awkward from a laptop; use polling).

With our key, the read-only probes `GET /v1/agents?pageNo=1&pageSize=5` and `GET /v1/agents/config/languages` returned `401 {"status":"failure","message":"Invalid API key"}` (3 runs).

## 3. Measurements

Client: MacBook, home network, Sep 2026, sequential calls, 3 to 4 runs each (`results-*.json` in `data/voice/spike/`).

| Call | Measured |
|---|---|
| TTS REST, ~4.5 s question (Hindi) | 0.8 to 2.2 s total, typically ~1.0 s (time to first byte 0.6 to 1.8 s) |
| TTS REST, 1.5 s answer | 0.5 to 0.7 s |
| TTS SSE, first audio chunk | 0.34 to 0.37 s; complete stream 0.8 to 0.9 s |
| STT REST, 1.5 to 5 s clip | 0.31 to 0.71 s total; server `processing_time` 0.19 to 0.51 s |
| STT WebSocket connect | 0.34 s (first run 1.4 s) |
| STT WebSocket, end of speech to final transcript | 0.69 to 0.78 s (of which server `latency` ~0.2 s; rest is VAD end-silence) |
| Platform API 401 | 0.8 to 1.0 s |

Rate limit (observed, not documented): 2 back-to-back requests succeed, the third gets `429 {"detail":{"error_code":"RATE_LIMITED",...}}` with no `Retry-After` or `X-RateLimit-*` headers. Requests spaced 1 s or more never failed (12 of 12). Fine for a 4-turn call; do not burst in tests. The probe paces at 1.2 s with backoff.

## 4. Answers (a) to (d)

**(a) Outbound calls.** Available in the product (Agent Builder plus Platform API `trigger_call`), but not through our key. Our `GNANI_API_KEY` authenticates only on the Speech API host; the Platform API host rejects it. Additional constraints from the docs: a pre-built agent (`botId`) is needed (created via console or `POST /v1/agents`), the callee number must be whitelisted with an OTP flow, and `environment=development` for Developer-role keys. The documented `trigger_call` is described as a test endpoint. Telephony number, DLT or consent handling for the finale is **UNVERIFIED**. Voice-agent behaviour is LLM-driven (system prompt); a strictly fixed script would need a prompt that reads verbatim, or the `greetingMessage`/`endMessage` fields (**UNVERIFIED** whether an LLM-free fixed-script turn is possible; conflicts with the spec's "no LLM persona" rule).

**(b) Languages.** Verified live: TTS `hi-IN` (13 Hindi voices), `en-IN`, `hi-en` (Poorvi). STT `hi-IN` and `en-IN`. Round trips: Hindi question, "haan, sahi hai", "nahi, abhi mat karo" (Devanagari), "Yes, that is right" all transcribed correctly. Mixed input "Haan, okay, theek hai. Please go ahead with the change." through `hi-en` TTS: STT with `hi-IN` gave Devanagari transliteration ("हाँ ओके ठीक है प्लीज़ गो अहेड विथ दी चेंज"), with `en-IN` gave Latin ("haan ok theek hai please go ahead with the change"). Implication for S11 section 5 keyword rules: STT output is in **Devanagari** for `hi-IN` ("हाँ", "नहीं"), so the classifier needs Devanagari keywords (हाँ, हां, जी हाँ, ठीक है, सही है, नहीं, ना, मत) as well as the Latin ones. Normalise the chandrabindu/anusvara variants (हाँ/हां). The macOS "Lekha" Hindi voice (non-Gnani) was also transcribed correctly ("हाँ सही है"), so STT is not just recognising its own TTS.

**(c) Transcripts and recordings.**
- Speech API (what we can use today): the transcript is returned inline (REST) or as `transcript` events (WebSocket). Gnani stores nothing we can fetch later; we must save transcript and audio hash ourselves (matches the S11 evidence design).
- Platform API (option A): transcript via `conversations/{id}/stats`, MP3 via `/audio`, or post-call webhook. Documented, **not exercised** (no valid key).

**(d) Auth, URLs, limits, modes.**
- Speech: base `https://api.vachana.ai`, header `X-API-Key-ID`; WebSocket uses lowercase `x-api-key-id` as an upgrade header (not a query param).
- Platform: base `https://api.inya.ai/platform`, header `x-api-key`; separate keys with `agents` / `conversations` scopes.
- Limits: 429 exists; no published numbers; observed ~2-request burst as above. STT REST: 60 s and 10 languages per docs. Free key is for testing (doc), production licence terms **UNVERIFIED** for the finale.
- Modes: TTS REST, SSE and WebSocket; STT REST, WebSocket (raw 16 kHz or 8 kHz PCM, 1024-byte frames at real-time cadence; 44.1 and 48 kHz accepted and resampled) and batch.
- STT REST accepted: wav (16 k and 8 k), ogg/Opus, mp3, flac, aac, m4a per docs. **WebM (what Chrome's MediaRecorder produces by default) was rejected with 400.** Not tested from a real browser (**UNVERIFIED**); the safe path is to send raw PCM over the WebSocket (preferred) or transcode server-side.

## 5. Recommendation: option B (browser session)

Reasons:
1. **Our key permits it today.** Every piece works with the Speech key: Hindi TTS, Hindi STT, Hinglish, streaming both ways. Option A cannot be started with this key (401 on the Platform API), needs a Platform key, an agent, and a whitelisted number first.
2. **Latency is good and controllable.** TTS first audio ~0.35 s (SSE), STT final ~0.7 s after the callee stops. A 4-turn confirmation (script, answer, confirm-back, answer) is limited by the ~45 s script, not the API.
3. **Stage reliability.** No PSTN, no ringing/no-answer/voicemail branches, no dependence on venue mobile coverage or the number staying whitelisted. Failure modes are venue Wi-Fi and mic permission, both rehearsable, and the S11 in-app checkbox fallback stays available.
4. **Fits the fixed-script rule.** We control every spoken word (TTS of the deterministic template) and every classification (deterministic keywords), with no LLM agent persona. Option A's agent is prompt-driven.
5. **Evidence is at least as good.** We hold the exact script string, the raw transcript events with timestamps, and can hash the recorded audio ourselves.

Where A would be better: it is more theatrical (a real phone rings for the "father") and matches the household reality of an elderly parent who will not open a web app. Keep it as a stretch goal if Gnani provides a Platform key and whitelists a teammate's number; the `VoiceClient` protocol in S11 section 6 already isolates the choice, so B loses nothing by going first.

Implementation notes for B:
- Play script: call TTS SSE (or REST with `container: mp3`) from the **server** (key must never reach the browser) and stream audio to the page.
- Listen: browser captures mic PCM (AudioWorklet, 16 kHz mono s16le, 1024-byte frames) and relays through our backend to `wss://api.vachana.ai/stt/v3/stream` (browsers cannot set the required upgrade headers, so a server-side proxy is mandatory).
- "No speech in 10 s" is our own timer (S11 `no_answer`); the server VAD emits `speech_start` and `transcript`.
- Use `x-format: verbatim` (default) and classify on the text; do not enable `transcribe` (ITN) for yes/no.
- Pace requests (burst limit above); pre-generate and cache the fixed confirm-back sentences.
- Numbers: pass spoken-form or let TN handle "10,00,000" (docs say normalisation is automatic); verify the "das lakh" rendering with the native speaker.

## 6. Open questions for Gnani office hours

1. Can our key (or a new one) be enabled for the Platform API (`agents` + `conversations` scopes) so we can place outbound calls? What is the process and lead time?
2. Whitelisting: can a teammate's number be whitelisted for the finale, and can several numbers be whitelisted? Any per-call or daily cap? Which caller ID shows up, and does calling work on the day (venue) in `production` vs `development` environment?
3. Can a voice agent be forced to speak a fixed script verbatim and ask a fixed question without LLM generation (for example, TTS-only turns plus ASR only)? Is there a "playback then listen" node?
4. Rate limits and quotas for Speech APIs: the real burst and sustained limits, and whether the finale key can be raised. We hit 429 on the third back-to-back request.
5. Licensing: is the free test key acceptable for a live investor demo on 10 Oct? Any usage or attribution requirements?
6. Best practice for browser microphone audio: is WebM/Opus going to be supported on `/stt/v3` (currently 400) and is there a browser SDK that avoids a server-side relay? Can the WebSocket accept the API key as a query param or subprotocol?
7. Hindi TTS text: recommended input script (Devanagari vs romanised Hindi) for `hi-IN` and `hi-en`, and pronunciation of Indian-number words ("das lakh"). Does STT have a domain hint for yes/no words?
8. Does the Speech API retain audio or transcripts (data residency, retention, DPDP posture), given the evidence stays on our side?
9. Post-call webhook from a laptop: any supported polling-only path for `conversationId` discovery after `trigger_call` (the trigger response does not return it)?
