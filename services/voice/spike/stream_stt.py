#!/usr/bin/env python3
"""Optional: measure Gnani realtime STT (WebSocket) latency on a local WAV.

Needs the `websockets` package, e.g.:
    uv run --with websockets python3 services/voice/spike/stream_stt.py --env-file ../../.env data/voice/spike/a_hi_haan.wav

Sends 16 kHz mono s16le PCM in 1024-byte frames at real-time cadence (32 ms),
then ~1.5 s of silence so server VAD closes the segment. Reports the time from
the last speech frame to the `transcript` message. Never prints the key.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import subprocess
import time
from pathlib import Path

import websockets

import probe

URL = "wss://api.vachana.ai/stt/v3/stream"
FRAME = 1024  # bytes = 512 samples @ s16le


def pcm16k(path: Path) -> bytes:
    return subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "s16le", "-ac", "1",
                           "-ar", "16000", "-"], check=True, capture_output=True).stdout


async def run(path: Path, lang: str) -> dict:
    pcm = pcm16k(path)
    pcm += b"\x00" * (32000 * 3 // 2)  # 1.5 s trailing silence for VAD end-of-speech
    pcm += b"\x00" * (-len(pcm) % FRAME)
    speech_end = len(pcm) - (32000 * 3 // 2)
    headers = {"x-api-key-id": probe._KEY, "lang_code": lang, "x-sample-rate": "16000", **probe.UA}
    events, t_speech_end = [], None
    t0 = time.perf_counter()
    async with websockets.connect(URL, additional_headers=headers) as ws:
        connected = json.loads(await ws.recv())
        t_conn = time.perf_counter() - t0

        async def sender():
            nonlocal t_speech_end
            for i in range(0, len(pcm), FRAME):
                await ws.send(pcm[i:i + FRAME])
                if t_speech_end is None and i + FRAME >= speech_end:
                    t_speech_end = time.perf_counter()
                await asyncio.sleep(0.032)

        send_task = asyncio.create_task(sender())
        try:
            while True:
                msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=8))
                now = time.perf_counter()
                msg["_t_ms_after_speech_end"] = round((now - t_speech_end) * 1000) if t_speech_end else None
                events.append(msg)
                if msg.get("type") == "transcript":
                    break
        except asyncio.TimeoutError:
            events.append({"type": "_timeout"})
        send_task.cancel()
    return {"call": "stt_ws", "input": str(path), "lang_code": lang, "connect_ms": round(t_conn * 1000),
            "connected_msg": connected, "events": events}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("wav")
    ap.add_argument("--lang", default="hi-IN")
    ap.add_argument("--env-file")
    a = ap.parse_args()
    probe._KEY = probe.load_key(a.env_file)
    probe.log(asyncio.run(run(Path(a.wav), a.lang)))


if __name__ == "__main__":
    main()
