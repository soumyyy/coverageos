#!/usr/bin/env python3
"""S11.1 Gnani access spike: reproducible, minimal, read-mostly API probe.

Stdlib only. Reads GNANI_API_KEY from the environment (or from --env-file,
which is parsed in-process so the key never appears on a command line).
The key is never printed; every string this script prints or saves is passed
through redact() first.

It NEVER places a phone call. The outbound-call endpoint is documented in
README.md but deliberately not invoked (no approved callee number exists).

Usage (from the repo root):
    python3 services/voice/spike/probe.py --env-file ../../.env all
    python3 services/voice/spike/probe.py tts|sse|stt|platform|all

Artifacts (audio, JSON results) go to data/voice/spike/, which is gitignored.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

SPEECH_BASE = "https://api.vachana.ai"          # Gnani Speech APIs (STT/TTS)
PLATFORM_BASE = "https://api.inya.ai/platform"  # Agent Builder Platform API (voice agents, calls)

REPO_ROOT = Path(__file__).resolve().parents[3]
OUT = REPO_ROOT / "data" / "voice" / "spike"

# The fixed S11 question, in Devanagari (what TTS should receive for hi-IN)
# and in the romanised form used in the spec.
QUESTION_DEVANAGARI = "नमस्ते. क्या आप इस बदलाव के लिए हाँ कहते हैं? कृपया हाँ या ना बोलिए."
QUESTION_ROMAN = "Namaste. Kya aap is badlaav ke liye haan kehte hain? Kripya haan ya na boliye."
ANSWER_DEVANAGARI = "हाँ, सही है."
DECLINE_DEVANAGARI = "नहीं, अभी मत करो."
ANSWER_EN = "Yes, that is right."

_KEY = ""
# Cloudflare in front of api.vachana.ai rejects the default "Python-urllib/x.y"
# User-Agent with HTTP 403 "error code: 1010". Any ordinary UA works.
UA = {"User-Agent": "coverageos-gnani-spike/0.1"}


def redact(s: str) -> str:
    return s.replace(_KEY, "<REDACTED_GNANI_API_KEY>") if _KEY else s


def log(obj) -> None:
    print(redact(obj if isinstance(obj, str) else json.dumps(obj, ensure_ascii=False, indent=2)))


def load_key(env_file: str | None) -> str:
    key = os.environ.get("GNANI_API_KEY", "")
    if not key and env_file:
        for line in Path(env_file).read_text().splitlines():
            if line.startswith("GNANI_API_KEY="):
                key = line.split("=", 1)[1].strip().strip("'\"")
    if not key:
        sys.exit("GNANI_API_KEY not set (export it or pass --env-file)")
    return key


# Observed (not documented): ~2 back-to-back requests succeed, the next gets 429
# RATE_LIMITED with no Retry-After / X-RateLimit headers; 1 s spacing never 429s.
PACE_S = 1.2


def http(method: str, url: str, headers: dict, body: bytes | None = None, timeout=60, retries=2):
    """Paced request with 429 backoff. Returns (status, headers, body, ttfb_ms, total_ms)."""
    for attempt in range(retries + 1):
        time.sleep(PACE_S)
        res = _http_once(method, url, headers, body, timeout)
        if res[0] != 429 or attempt == retries:
            return res
        time.sleep(2 ** attempt)
    return res


def _http_once(method: str, url: str, headers: dict, body: bytes | None, timeout):
    req = urllib.request.Request(url, data=body, method=method, headers={**UA, **headers})
    t0 = time.perf_counter()
    try:
        resp = urllib.request.urlopen(req, timeout=timeout)
        status, rh = resp.status, dict(resp.headers)
    except urllib.error.HTTPError as e:
        resp, status, rh = e, e.code, dict(e.headers)
    first = resp.read(1)
    ttfb = (time.perf_counter() - t0) * 1000
    rest = resp.read()
    total = (time.perf_counter() - t0) * 1000
    return status, rh, first + rest, round(ttfb), round(total)


def tts_body(text: str, language: str, voice: str, sample_rate=16000) -> dict:
    return {
        "text": text,
        "voice": voice,
        "model": "timbre-v2.5",
        "language": language,
        "speed": 1.0,
        "audio_config": {"sample_rate": sample_rate, "num_channels": 1, "sample_width": 2,
                         "encoding": "linear_pcm", "container": "wav"},
    }


def tts(name: str, text: str, language: str, voice: str) -> dict:
    body = tts_body(text, language, voice)
    st, rh, data, ttfb, total = http(
        "POST", f"{SPEECH_BASE}/api/v1/tts/inference",
        {"Content-Type": "application/json", "X-API-Key-ID": _KEY}, json.dumps(body).encode())
    res = {"call": "tts_rest", "name": name, "request": body, "status": st,
           "content_type": rh.get("Content-Type") or rh.get("content-type"),
           "bytes": len(data), "ttfb_ms": ttfb, "total_ms": total}
    if st == 200:
        path = OUT / f"{name}.wav"
        path.write_bytes(data)
        res["saved"] = str(path.relative_to(REPO_ROOT))
        res["audio_seconds"] = wav_seconds(path)
    else:
        res["error_body"] = data[:500].decode("utf-8", "replace")
    return res


def tts_sse(text: str, language: str, voice: str) -> dict:
    body = tts_body(text, language, voice)
    req = urllib.request.Request(
        f"{SPEECH_BASE}/api/v1/tts/sse", data=json.dumps(body).encode(), method="POST",
        headers={**UA, "Content-Type": "application/json", "X-API-Key-ID": _KEY, "Accept": "text/event-stream"})
    time.sleep(PACE_S)
    t0 = time.perf_counter()
    first_audio_ms, chunks, events, audio = None, 0, [], b""
    try:
        resp = urllib.request.urlopen(req, timeout=60)
        status = resp.status
        event = None
        for raw in resp:
            line = raw.decode("utf-8", "replace").rstrip("\n")
            if line.startswith("event:"):
                event = line[6:].strip()
                if event not in events:
                    events.append(event)
            elif line.startswith("data:"):
                try:
                    d = json.loads(line[5:].strip())
                except json.JSONDecodeError:
                    continue
                b64 = d.get("audio") or (d.get("data") or {}).get("audio") if isinstance(d, dict) else None
                if b64:
                    if first_audio_ms is None:
                        first_audio_ms = round((time.perf_counter() - t0) * 1000)
                    chunks += 1
                    audio += base64.b64decode(b64)
    except urllib.error.HTTPError as e:
        return {"call": "tts_sse", "status": e.code, "error_body": e.read()[:500].decode("utf-8", "replace")}
    total = round((time.perf_counter() - t0) * 1000)
    (OUT / "q_hi_sse.wav").write_bytes(audio)  # stream is one WAV (RIFF header in chunk 1)
    return {"call": "tts_sse", "status": status, "events_seen": events, "audio_chunks": chunks,
            "audio_bytes": len(audio), "first_audio_ms": first_audio_ms, "total_ms": total}


def stt(wav: Path, language: str, fmt: str = "verbatim") -> dict:
    boundary = uuid.uuid4().hex
    parts = []
    for k, v in (("language_code", language), ("format", fmt)):
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    parts.append((f'--{boundary}\r\nContent-Disposition: form-data; name="audio_file"; '
                  f'filename="{wav.name}"\r\nContent-Type: audio/wav\r\n\r\n').encode() + wav.read_bytes() + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    st, rh, data, ttfb, total = http(
        "POST", f"{SPEECH_BASE}/stt/v3",
        {"Content-Type": f"multipart/form-data; boundary={boundary}", "X-API-Key-ID": _KEY}, b"".join(parts))
    try:
        parsed = json.loads(data)
    except json.JSONDecodeError:
        parsed = data[:500].decode("utf-8", "replace")
    return {"call": "stt_rest", "input": str(wav.relative_to(REPO_ROOT)), "language_code": language,
            "format": fmt, "status": st, "total_ms": total, "response": parsed}


def platform_get(path: str) -> dict:
    """Read-only Platform API probe (does the key work on api.inya.ai?)."""
    st, rh, data, ttfb, total = http("GET", f"{PLATFORM_BASE}{path}", {"x-api-key": _KEY})
    try:
        parsed = json.loads(data)
    except json.JSONDecodeError:
        parsed = data[:300].decode("utf-8", "replace")
    return {"call": "platform_get", "path": path, "status": st, "total_ms": total, "response": parsed}


def wav_seconds(path: Path) -> float | None:
    """Gnani TTS WAVs carry 0xFFFFFFFF RIFF/data sizes (streaming header), so the
    stdlib wave module reports nonsense. Derive duration from the byte count."""
    raw = path.read_bytes()
    if raw[:4] != b"RIFF" or raw[36:40] != b"data":
        return None
    rate = int.from_bytes(raw[24:28], "little")
    block_align = int.from_bytes(raw[32:34], "little")
    return round((len(raw) - 44) / (rate * block_align), 2)


def macos_say(text: str, name: str) -> Path | None:
    """An independent (non-Gnani) Hindi voice for the answer clip, via macOS `say -v Lekha`."""
    aiff, wav = OUT / f"{name}.aiff", OUT / f"{name}.wav"
    try:
        subprocess.run(["say", "-v", "Lekha", "-o", str(aiff), text], check=True)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(aiff), "-ar", "16000", "-ac", "1", str(wav)],
                       check=True)
        return wav
    except (FileNotFoundError, subprocess.CalledProcessError):
        return None


def main() -> None:
    global _KEY
    ap = argparse.ArgumentParser()
    ap.add_argument("what", choices=["tts", "sse", "stt", "platform", "all"], nargs="?", default="all")
    ap.add_argument("--env-file")
    ap.add_argument("--voice", default="Chitra")
    args = ap.parse_args()
    _KEY = load_key(args.env_file)
    OUT.mkdir(parents=True, exist_ok=True)
    results = []

    if args.what in ("tts", "stt", "all"):
        results.append(tts("q_hi_devanagari", QUESTION_DEVANAGARI, "hi-IN", args.voice))
        results.append(tts("q_hi_roman", QUESTION_ROMAN, "hi-IN", args.voice))
        results.append(tts("q_hinglish_roman", QUESTION_ROMAN, "hi-en", "Poorvi"))
        results.append(tts("a_hi_haan", ANSWER_DEVANAGARI, "hi-IN", "Vikrant"))
        results.append(tts("a_hi_nahi", DECLINE_DEVANAGARI, "hi-IN", "Vikrant"))
        results.append(tts("a_en_yes", ANSWER_EN, "en-IN", "Pranav"))
    if args.what in ("sse", "all"):
        results.append(tts_sse(QUESTION_DEVANAGARI, "hi-IN", args.voice))
    if args.what in ("stt", "all"):
        for n, lang in (("q_hi_devanagari", "hi-IN"), ("q_hi_roman", "hi-IN"), ("q_hinglish_roman", "hi-IN"),
                        ("a_hi_haan", "hi-IN"), ("a_hi_nahi", "hi-IN"), ("a_en_yes", "en-IN")):
            if (OUT / f"{n}.wav").exists():
                results.append(stt(OUT / f"{n}.wav", lang))
        say = macos_say(ANSWER_DEVANAGARI, "a_hi_haan_macos_lekha")
        if say:
            results.append(stt(say, "hi-IN"))
    if args.what in ("platform", "all"):
        results.append(platform_get("/v1/agents?pageNo=1&pageSize=5"))
        results.append(platform_get("/v1/agents/config/languages"))

    stamp = time.strftime("%Y%m%dT%H%M%S")
    out = OUT / f"results-{stamp}.json"
    out.write_text(redact(json.dumps(results, ensure_ascii=False, indent=2)))
    log(results)
    log(f"saved {out.relative_to(REPO_ROOT)}")


if __name__ == "__main__":
    main()
