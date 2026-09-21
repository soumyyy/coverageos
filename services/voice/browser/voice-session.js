// Browser side of the S11 voice verification WebSocket bridge (spec §4). Talks only
// to our own backend: the Gnani key never reaches the browser. No framework; a plain
// ES module the demo page imports directly.

/** Patches a Gnani WAV's streaming-header 0xFFFFFFFF sizes to the real byte counts,
 * for browsers whose decodeAudioData rejects the streaming header as-is. */
function patchWavHeader(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const riffSize = arrayBuffer.byteLength - 8;
  const dataSize = arrayBuffer.byteLength - 44;
  view.setUint32(4, riffSize, true);
  view.setUint32(40, dataSize, true);
  return arrayBuffer;
}

async function decodeWav(audioContext, arrayBuffer) {
  try {
    return await audioContext.decodeAudioData(arrayBuffer.slice(0));
  } catch (err) {
    return await audioContext.decodeAudioData(patchWavHeader(arrayBuffer.slice(0)));
  }
}

async function playBuffer(audioContext, audioBuffer) {
  return new Promise((resolve) => {
    const source = audioContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(audioContext.destination);
    source.onended = () => resolve();
    source.start();
  });
}

/**
 * Mounts a voice verification session against `wsUrl`.
 * @param {{wsUrl: string, onCaption?: (data: {turn:number, text:string}) => void,
 *   onDone?: (data: {outcome: string|null, confidence: number|null}) => void,
 *   onError?: (data: {code: string}) => void}} options
 * @returns {Promise<{stop: () => void}>}
 */
export async function mountVoiceSession({ wsUrl, onCaption, onDone, onError }) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
  } catch (err) {
    onError && onError({ code: "MIC_DENIED" });
    return { stop() {} };
  }

  const audioContext = new (window.AudioContext || window.webkitAudioContext)();
  await audioContext.audioWorklet.addModule(new URL("./pcm-worklet.js", import.meta.url));

  const source = audioContext.createMediaStreamSource(stream);
  const worklet = new AudioWorkletNode(audioContext, "pcm-worklet");
  source.connect(worklet);

  const ws = new WebSocket(wsUrl);
  ws.binaryType = "arraybuffer";

  let forwardingMic = false;
  worklet.port.onmessage = (event) => {
    if (forwardingMic && ws.readyState === WebSocket.OPEN) {
      ws.send(event.data);
    }
  };

  function stop() {
    forwardingMic = false;
    try {
      worklet.disconnect();
      source.disconnect();
    } catch (err) {
      // already disconnected
    }
    stream.getTracks().forEach((track) => track.stop());
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close();
    }
  }

  let pendingPlay = null; // {turn, mime, duration_s} awaiting its binary frame

  ws.addEventListener("message", async (event) => {
    if (typeof event.data !== "string") {
      // Binary frame: the WAV audio for the `play` message we just received.
      if (!pendingPlay) return;
      const turn = pendingPlay.turn;
      forwardingMic = false;
      const audioBuffer = await decodeWav(audioContext, event.data);
      await playBuffer(audioContext, audioBuffer);
      pendingPlay = null;
      ws.send(JSON.stringify({ type: "played", turn }));
      return;
    }

    const message = JSON.parse(event.data);
    switch (message.type) {
      case "play":
        pendingPlay = message;
        break;
      case "listening":
        forwardingMic = true;
        break;
      case "heard":
        onCaption && onCaption({ turn: message.turn, text: message.text });
        break;
      case "done":
        forwardingMic = false;
        onDone && onDone({ outcome: message.outcome, confidence: message.confidence });
        stop();
        break;
      case "error":
        forwardingMic = false;
        onError && onError({ code: message.code });
        stop();
        break;
      default:
        break;
    }
  });

  ws.addEventListener("error", () => {
    onError && onError({ code: "WS_ERROR" });
  });

  return { stop };
}
