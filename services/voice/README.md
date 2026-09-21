# S11 voice verification — manual browser test

This is the manual, human-in-the-loop test for the browser voice channel
(`gnani_browser_session`). Automated coverage lives in
`services/core/tests/verification/` and `services/voice/browser/pcm.test.mjs`; this
page is for actually hearing the TTS and speaking into a mic.

## Run it

Two commands, in two terminals, from the repo root:

```bash
cd services/core && VOICE_CHANNEL=gnani_browser_session VOICE_DEV_CORS=1 \
  uv run uvicorn app.main:app --port 8000 --reload
```

(`GNANI_API_KEY` comes from the root `.env`, per `CONTRIBUTING.md`.)

```bash
python3 -m http.server 8080 --directory services/voice/browser
```

Then open `http://localhost:8080/demo.html` in Chrome and click **Start**.

## Microphone permission

Chrome only grants microphone access on `localhost`/`127.0.0.1` or HTTPS — serving
`demo.html` over plain HTTP from any other host will silently fail `getUserMedia`.
The page shows the `MIC_DENIED` error and points at the in-app "confirmed in person"
fallback if the mic is denied or unavailable.

## Manual checklist (task S11.9, step 2)

With a teammate playing "Simulated policyholder (teammate)" on a microphone, run the
demo page end to end three times and record the outcome of each in the PR:

1. **yes / yes** — say "haan" (or "yes"), then confirm the confirm-back with "haan"/"yes"
   again. Expect outcome `confirmed`.
2. **no / yes** — say "nahi" (or "no"), then confirm the confirm-back heard it
   correctly with "haan"/"yes". Expect outcome `declined`.
3. **silence** — say nothing for turn 1. Expect outcome `no_answer` after the 10s
   no-speech timeout, with no confirm-back spoken.

Also confirm the **echo guard** on laptop speakers: with the mic close to the
speakers, the transcript captions must never contain the agent's own script sentence
(the server only starts forwarding mic audio after it has sent `listening`, which
itself only follows the browser's `played` acknowledgement).

## Human prerequisites (spec §0, plan ruling 8)

- A native Hindi speaker reads `docs/demo/voice-script.md` aloud and marks
  corrections before the script is used live (deadline in `tasks/todo.md`).
- The three-run result above and the live TTS→STT smoke numbers (task S11.9, step 1)
  go in the PR description, never raw audio or transcripts in the repo.
