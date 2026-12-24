/** What comes from scrcpy's server on the connection of the video, or of the sound: there a picture is a piece of it. */
export type Packet =
  /** A new video begins, of this size. */
  | { size: { width: number; height: number } }
  /** What stands before the first picture (H.264's SPS and PPS). */
  | { config: Uint8Array }
  | { picture: Uint8Array; isKey: boolean };

/** The device's name and the codec, which come once. With the sound only the codec does. */
const INTRO = 64 + 4;
export const SOUND_INTRO = 4;
const HEAD = 12;
const SESSION = 0x80;
const CONFIG = 0x40;
const KEY = 0x20;

/** The device does not give what was asked for. */
export class NothingError extends Error {}

/** Parts it into packets. They come cut anywhere. */
export class Packets {
  #parts: Uint8Array[] = [];
  #size = 0;
  #isIntroduced = false;
  readonly #intro: number;

  constructor(intro = INTRO) {
    this.#intro = intro;
  }

  /** The packets that are whole now. */
  take(part: Uint8Array): Packet[] {
    this.#parts.push(part);
    this.#size += part.length;
    const packets: Packet[] = [];
    if (!this.#isIntroduced) {
      const intro = this.#peek(this.#intro);
      if (!intro) return packets;
      // In place of a codec: it has none of it to give.
      if (intro.slice(this.#intro - 4, this.#intro).every((byte) => byte <= 1)) throw new NothingError();
      this.#drop(this.#intro);
      this.#isIntroduced = true;
    }
    for (;;) {
      const head = this.#peek(HEAD);
      if (!head) return packets;
      const flags = head[0]!;
      const numbers = new DataView(head.buffer, head.byteOffset);
      if (flags & SESSION) {
        packets.push({ size: { width: numbers.getUint32(4), height: numbers.getUint32(8) } });
        this.#drop(HEAD);
        continue;
      }
      const length = numbers.getUint32(8);
      const data = this.#peek(HEAD + length)?.slice(HEAD, HEAD + length);
      if (!data) return packets;
      packets.push(flags & CONFIG ? { config: data } : { picture: data, isKey: (flags & KEY) !== 0 });
      this.#drop(HEAD + length);
    }
  }

  /** All there is, once that is so many bytes. Parts are only put together then: a picture has many. */
  #peek(bytes: number): Uint8Array | undefined {
    if (this.#size < bytes) return undefined;
    if (this.#parts.length > 1) this.#parts = [Buffer.concat(this.#parts)];
    return this.#parts[0];
  }

  #drop(bytes: number): void {
    this.#parts = [this.#parts[0]!.subarray(bytes)];
    this.#size -= bytes;
  }
}

/** The bytes for the profile, what it keeps to and the level, which follow the head of an SPS. */
export function profileOf(config: Uint8Array): Uint8Array {
  for (let at = 0; at + 6 < config.length; at++)
    if (config[at] === 0 && config[at + 1] === 0 && config[at + 2] === 1 && (config[at + 3]! & 0x1f) === 7)
      return config.subarray(at + 4, at + 7);
  throw new Error("The video does not say what it is");
}
