import type { FromPage } from "../messages";

const OPUS = { codec: "opus", sampleRate: 48_000, numberOfChannels: 2 };
/** So long a piece waits before it is heard, for the next ones to be there in time. From far away they come bundled. */
const LEAD_S = 0.08;
const FAR_LEAD_S = 0.12;
/** Once it is this late some of it is left out, else the sound would stay behind the picture. */
const LATEST_S = 0.4;
const SPEECH_RATE = 16_000;
/** 32 ms of it. */
const SPEECH_PIECE = 512;

export type Player = { play: (piece: Uint8Array<ArrayBuffer>) => void; close: () => void };

export const canHear = () => typeof AudioDecoder !== "undefined";

/** Plays pieces of Opus. It has to be opened by a press: a browser lets no page make a sound by itself. */
export function openPlayer(isFar: boolean, onEnd: (why: string) => void): Player {
  const lead = isFar ? FAR_LEAD_S : LEAD_S;
  const context = new AudioContext({ sampleRate: OPUS.sampleRate, latencyHint: "interactive" });
  // It fails when this is closed before.
  context.resume().catch(() => {});
  let next = 0;
  let time = 0;
  let isLate = false;
  const decoder = new AudioDecoder({
    output: (data) => {
      const { numberOfFrames: frames, numberOfChannels: channels, sampleRate } = data;
      const sound = context.createBuffer(channels, frames, sampleRate);
      for (let i = 0; i < channels; i++) data.copyTo(sound.getChannelData(i), { planeIndex: i, format: "f32-planar" });
      data.close();
      const now = context.currentTime;
      if (next < now) next = now + lead;
      isLate = next > now + (isLate ? lead : LATEST_S);
      if (isLate) return;
      const source = new AudioBufferSourceNode(context, { buffer: sound });
      source.connect(context.destination);
      source.start(next);
      next += sound.duration;
    },
    error: (error) => onEnd(error.message),
  });
  decoder.configure(OPUS);
  return {
    play: (piece) => {
      if (decoder.state !== "configured") return;
      decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: time, data: piece }));
      // They come one after the other: the time is only there to tell them apart.
      time += 20_000;
    },
    close: () => {
      if (decoder.state !== "closed") decoder.close();
      void context.close();
    },
  };
}

/** Hears the person until it is called. Fails when they do not let it. `onEnd`: the microphone was taken away. */
export async function openMicrophone(send: (message: FromPage) => void, onEnd: () => void): Promise<() => void> {
  const heard = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const context = new AudioContext({ sampleRate: SPEECH_RATE });
  const close = () => {
    for (const track of heard.getTracks()) track.stop();
    void context.close();
  };
  try {
    for (const track of heard.getTracks()) track.addEventListener("ended", onEnd);
    // Its successor has to load a script of its own, which hosts do not let a page do.
    const listener = context.createScriptProcessor(SPEECH_PIECE, 1, 1);
    listener.addEventListener("audioprocess", ({ inputBuffer }) => {
      const piece = Int16Array.from(inputBuffer.getChannelData(0), (one) => Math.max(-1, Math.min(1, one)) * 0x7fff);
      send({ speak: btoa(String.fromCharCode(...new Uint8Array(piece.buffer))) });
    });
    context.createMediaStreamSource(heard).connect(listener);
    // It gives nothing to hear, but works only when it leads somewhere.
    listener.connect(context.destination);
    await context.resume();
  } catch (error) {
    close();
    throw error;
  }
  return close;
}
