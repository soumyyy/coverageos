"""Live TTS -> STT smoke check: `python -m app.verification.smoke tts-stt`.

Needs GNANI_API_KEY in the root .env; skips with a clear message otherwise. This is
the only place in S11 that touches the real network (rate-limit rule, plan §"Rate
limit"). Builds household A's Hindi script, synthesises it, prints the duration and
fails if it exceeds 45s, feeds the WAV into STT and prints the transcript, then runs
a synthetic confirm-back answer through the deterministic classifier. Writes artifacts
to gitignored data/voice/smoke/. Prints no key.
"""
import asyncio
import json
import os
import sys

from app.contracts import builders
from app.verification.classify import classify_turn
from app.verification.gnani import GnaniSTTStream, GnaniTTS
from app.verification.models import TranscriptLine
from app.verification.ports import voice_data_dir
from app.verification.scripts import build_script

MAX_SCRIPT_DURATION_S = 45.0
WAV_HEADER_BYTES = 44


async def _transcribe(stt: GnaniSTTStream, pcm: bytes, *, max_events: int = 20, timeout_s: float = 2.0) -> str:
    await stt.feed(pcm)
    text = ""
    for _ in range(max_events):
        event = await stt.next_event(timeout_s=timeout_s)
        if event is None:
            break
        if event.get("type") == "transcript":
            text = event.get("text", "")
            if event.get("is_final"):
                break
    return text


async def run_tts_stt_smoke() -> int:
    api_key = os.environ.get("GNANI_API_KEY", "")
    if not api_key:
        print("GNANI_API_KEY is not set (copy .env.example to .env; get the key from Soumya) - skipping live smoke.")
        return 0

    rec = builders.recommendation_a()
    cand = next(c for c in rec.candidates if c.candidate_id == rec.chosen_candidate_id)
    script = build_script(
        rec, cand, lang="hi-IN", product_display_name="Super Star",
        manager_label="आपकी बेटी", policyholder_label="आप",
    )

    tts = GnaniTTS(api_key, voice=os.environ.get("VOICE_TTS_VOICE", "Chitra"))
    wav, duration_s = await tts.synth(script, "hi-IN")
    print(f"TTS duration: {duration_s:.2f}s")
    if duration_s > MAX_SCRIPT_DURATION_S:
        print(f"FAIL: script exceeds the {MAX_SCRIPT_DURATION_S}s cap")
        return 1

    out_dir = voice_data_dir() / "smoke"
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "script_hi.wav").write_bytes(wav)

    async with GnaniSTTStream(api_key, "hi-IN") as stt:
        transcript_text = await _transcribe(stt, wav[WAV_HEADER_BYTES:])
    print(f"STT transcript: {transcript_text}")

    answer_text = "हाँ, सही है"
    answer_wav, _ = await tts.synth(answer_text, "hi-IN")
    async with GnaniSTTStream(api_key, "hi-IN") as stt:
        answer_transcript = await _transcribe(stt, answer_wav[WAV_HEADER_BYTES:])
    line = TranscriptLine(speaker="callee", text=answer_transcript, t_start_s=0.0, t_end_s=1.0)
    turn = classify_turn([line])
    print(f"Round-trip answer '{answer_transcript}' classified as: {turn}")

    (out_dir / "transcript.json").write_text(
        json.dumps(
            {
                "script_duration_s": duration_s,
                "script_transcript": transcript_text,
                "answer_transcript": answer_transcript,
                "answer_classified_as": turn,
            },
            ensure_ascii=False, indent=2,
        ),
        encoding="utf-8",
    )
    return 0


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] != "tts-stt":
        print("usage: python -m app.verification.smoke tts-stt")
        sys.exit(1)
    sys.exit(asyncio.run(run_tts_stt_smoke()))
