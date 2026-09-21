import test from "node:test";
import assert from "node:assert/strict";
import { downsampleTo16k, frame1024 } from "./pcm-worklet.js";

test("48kHz input downsamples to exactly one third the samples at 16kHz", () => {
  const input = new Float32Array(48000 * 3); // a multiple of 3
  const out = downsampleTo16k(input, 48000);
  assert.equal(out.length, input.length / 3);
});

test("full-scale +1.0 clips to 32767 and -1.0 clips to -32768", () => {
  const out = downsampleTo16k(new Float32Array([1.0, -1.0, 2.5, -2.5]), 16000);
  assert.equal(out[0], 32767);
  assert.equal(out[1], -32768);
  assert.equal(out[2], 32767);
  assert.equal(out[3], -32768);
});

test("frame1024 emits only full 1024-byte frames and carries the remainder", () => {
  const samples = new Int16Array(600); // 600 samples = 1200 bytes -> one full frame + 176-byte remainder
  for (let i = 0; i < samples.length; i++) samples[i] = i;

  const first = frame1024(samples);
  assert.equal(first.frames.length, 1);
  assert.equal(first.frames[0].length, 1024);
  assert.equal(first.remainder.length, 88); // 600 - 512

  const next = new Int16Array(512); // remainder (88) + 424 new samples = exactly one frame
  next.set(first.remainder);
  for (let i = first.remainder.length; i < next.length; i++) next[i] = i;

  const second = frame1024(next);
  assert.equal(second.frames.length, 1);
  assert.equal(second.frames[0].length, 1024);
  assert.equal(second.remainder.length, 0);
});

test("frame1024 on fewer than 512 samples yields no frames and the full remainder", () => {
  const samples = new Int16Array(100);
  const { frames, remainder } = frame1024(samples);
  assert.equal(frames.length, 0);
  assert.equal(remainder.length, 100);
});
