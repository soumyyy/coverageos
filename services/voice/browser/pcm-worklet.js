// AudioWorklet: downsamples the device's mic input (usually 44.1/48 kHz float32) to
// 16 kHz mono signed-16-bit little-endian PCM, framed into exactly-1024-byte chunks
// for the STT WebSocket. The downsample/framing math is kept in plain exported
// functions so it is unit-testable in Node without a browser (see pcm.test.mjs);
// only `registerProcessor` needs a real AudioWorkletGlobalScope.

const SAMPLES_PER_FRAME = 512; // 1024 bytes / 2 bytes per sample
const TARGET_SAMPLE_RATE = 16000;

// Nearest-neighbour decimation from `inRate` down to 16 kHz. Good enough for
// speech-to-text (Gnani resamples anyway); not an anti-aliased resampler.
export function downsampleTo16k(float32, inRate) {
  const ratio = inRate / TARGET_SAMPLE_RATE;
  const outLength = Math.floor(float32.length / ratio);
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const srcIndex = Math.floor(i * ratio);
    const clamped = Math.max(-1, Math.min(1, float32[srcIndex]));
    out[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }
  return out;
}

function int16ToBytes(int16Array) {
  const bytes = new Uint8Array(int16Array.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < int16Array.length; i++) {
    view.setInt16(i * 2, int16Array[i], true); // little-endian, matches Gnani's s16le
  }
  return bytes;
}

// Pure: takes the int16 samples on hand (including any remainder carried over from
// the previous call, prepended by the caller) and returns full 1024-byte frames plus
// whatever is left over (< 1024 bytes), for the caller to prepend next time.
export function frame1024(int16Samples) {
  const frames = [];
  let i = 0;
  while (int16Samples.length - i >= SAMPLES_PER_FRAME) {
    frames.push(int16ToBytes(int16Samples.subarray(i, i + SAMPLES_PER_FRAME)));
    i += SAMPLES_PER_FRAME;
  }
  return { frames, remainder: int16Samples.subarray(i) };
}

if (typeof AudioWorkletProcessor !== "undefined") {
  class PCMWorkletProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this._remainder = new Int16Array(0);
    }

    process(inputs) {
      const input = inputs[0];
      const channel0 = input && input[0];
      if (!channel0 || channel0.length === 0) return true;

      const down = downsampleTo16k(channel0, sampleRate);
      const combined = new Int16Array(this._remainder.length + down.length);
      combined.set(this._remainder);
      combined.set(down, this._remainder.length);

      const { frames, remainder } = frame1024(combined);
      this._remainder = remainder;
      for (const frame of frames) {
        this.port.postMessage(frame, [frame.buffer]);
      }
      return true;
    }
  }

  // eslint-disable-next-line no-undef
  registerProcessor("pcm-worklet", PCMWorkletProcessor);
}
