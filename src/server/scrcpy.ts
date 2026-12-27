import { type ChildProcess, spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import { connect, type Socket } from "node:net";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { Awake } from "./awake";
import { adb } from "./devices";
import { NothingError, type Packet, Packets, SOUND_INTRO } from "./packets";
import { ended } from "./run";
import { sdk } from "./sdk";

/** It has to be told its own version, and takes no other. */
const VERSION = "5.0.1";
const SERVER = fileURLToPath(new URL(`../../vendor/scrcpy-server-v${VERSION}`, import.meta.url));
/** The longer side of the picture. An emulator makes the video without help of the graphics card: more is less smooth. */
export const LONGEST = 1600;
/** Bits in a second, for a page that is on a phone or on another computer. It is enough for its smaller pictures. */
const FAR_RATE = 4_000_000;
/** Nothing is lost on the way there, and a picture that stands by itself is large. So many seconds are between two. */
const FAR_KEYS_S = 60;
const TRIES = 200;
const TRY_MS = 50;
const COPY_MS = 1500;

const awake = new Awake();

/** `longest`: the longer side of the picture, for a page that is somewhere else. */
type Options = { signal?: AbortSignal | undefined; hasVideo?: boolean; longest?: number | undefined };

/** Starts scrcpy's server on a device, and gives the first of the connections it takes. `connect` makes the next. */
async function launch(serial: string, wanted: string[], signal?: AbortSignal) {
  const name = randomInt(0x7fffffff).toString(16).padStart(8, "0");
  const file = `/data/local/tmp/android-simulator-${name}.jar`;
  await adb(serial, "push", SERVER, file);
  const port = Number(await adb(serial, "forward", "tcp:0", `localabstract:scrcpy_${name}`));
  const options = [`scid=${name}`, "tunnel_forward=true", ...wanted];
  const server = [`CLASSPATH=${file}`, "app_process", "/", "com.genymobile.scrcpy.Server", VERSION, ...options];
  // When this program is ended hard before it does that itself.
  server.push(`; rm -f ${file}`);
  const child = spawn(sdk().adb, ["-s", serial, "shell", ...server], { stdio: ["ignore", "pipe", "ignore"] });
  const said = text(child.stdout);
  try {
    return { child, socket: await first(port, child, signal), connect: () => connect(port, "127.0.0.1") };
  } catch (error) {
    const hasEnded = child.exitCode !== null;
    child.kill();
    const why = hasEnded && (await said).split("\n").findLast((line) => line.includes("ERROR"));
    throw why ? new Error(why.replace(/.*ERROR:\s*/, "")) : error;
  } finally {
    // It has read all of it, and the connections stay.
    setTimeout(() => {
      void adb(serial, "forward", "--remove", `tcp:${port}`).catch(() => {});
      void adb(serial, "shell", `rm -f ${file}`).catch(() => {});
    }, 1000).unref();
  }
}

/** It ends by itself once its connections have, and puts back what it has changed on the device. */
const letEnd = (child: ChildProcess) => void setTimeout(() => child.kill(), 3000).unref();

/** What a device plays, in pieces of Opus, until the signal. Meanwhile it is silent itself. */
export async function* soundOf(serial: string, signal: AbortSignal): AsyncGenerator<Uint8Array> {
  const { child, socket } = await launch(serial, ["video=false", "control=false", "send_device_meta=false"], signal);
  const end = () => socket.destroy();
  signal.addEventListener("abort", end);
  if (signal.aborted) end();
  try {
    const packets = new Packets(SOUND_INTRO);
    for await (const part of socket)
      for (const packet of packets.take(part as Buffer)) if ("picture" in packet) yield packet.picture;
    throw new Error("The sound has ended");
  } catch (error) {
    if (signal.aborted) return;
    throw error instanceof NothingError
      ? new Error("This device does not give its sound: Android 11 or newer does")
      : error;
  } finally {
    signal.removeEventListener("abort", end);
    end();
    letEnd(child);
  }
}

/** scrcpy's server on a device: its screen, and the way for touches and keys. */
export class Scrcpy {
  readonly #video: Socket | undefined;
  readonly #control: Socket;
  readonly #child: ChildProcess;
  readonly ended: Promise<void>;
  #heard = Buffer.alloc(0);
  #onText: ((text: string) => void) | undefined;
  readonly #letSleep: (() => void) | undefined;

  private constructor(serial: string, video: Socket | undefined, control: Socket, child: ChildProcess) {
    if (video) this.#letSleep = awake.hold(serial);
    this.#video = video;
    this.#control = control;
    this.#child = child;
    this.ended = ended(child);
    control.setNoDelay(true);
    control.on("error", () => {});
    control.on("data", (data: Buffer) => this.#hear(data));
  }

  /**
   * Without the video there is only the way for touches and keys, which are counted in the screen's pixels then. With it
   * a device that is on a cable or a charger does not fall asleep.
   */
  static async start(serial: string, { signal, hasVideo = true, longest }: Options = {}): Promise<Scrcpy> {
    const video = hasVideo
      ? [`max_size=${Math.min(LONGEST, longest ?? LONGEST)}`, "max_fps=60"]
      : ["video=false", "send_device_meta=false"];
    if (hasVideo && longest !== undefined)
      video.push(`video_bit_rate=${FAR_RATE}`, `video_codec_options=i-frame-interval:int=${FAR_KEYS_S}`);
    // What is copied on a device stays there, until the person copies it with the menu.
    const options = ["audio=false", ...video, "clipboard_autosync=false"];
    const { child, socket, connect: more } = await launch(serial, options, signal);
    return hasVideo ? new Scrcpy(serial, socket, more(), child) : new Scrcpy(serial, undefined, socket, child);
  }

  /** Until it ends. While nobody asks for the next one the device waits, and leaves out pictures in between. */
  async *packets(): AsyncGenerator<Packet> {
    const packets = new Packets();
    for await (const part of this.#video ?? []) yield* packets.take(part as Buffer);
  }

  say(message: Buffer): void {
    if (this.#control.writable) this.#control.write(message);
  }

  /** The text that the device answers to a copy. */
  text(): Promise<string> {
    return new Promise((resolve, reject) => {
      const late = setTimeout(() => reject(new Error("Nothing was copied")), COPY_MS);
      this.#onText = (text) => {
        clearTimeout(late);
        resolve(text);
      };
    });
  }

  close(): void {
    this.#letSleep?.();
    this.#video?.destroy();
    this.#control.destroy();
    letEnd(this.#child);
  }

  /** Texts are all that it says with these options: a zero, their length, and the text. */
  #hear(data: Buffer): void {
    this.#heard = Buffer.concat([this.#heard, data]);
    while (this.#heard.length >= 5 && this.#heard[0] === 0) {
      const end = 5 + this.#heard.readUInt32BE(1);
      if (this.#heard.length < end) return;
      this.#onText?.(this.#heard.toString("utf8", 5, end));
      this.#heard = this.#heard.subarray(end);
    }
  }
}

/** adb takes a connection before the server on the device is there. One byte says that it is. */
async function first(port: number, child: ChildProcess, signal?: AbortSignal): Promise<Socket> {
  for (let i = 0; i < TRIES && child.exitCode === null; i++) {
    signal?.throwIfAborted();
    const socket = connect(port, "127.0.0.1");
    const isThere = await new Promise<boolean>((done) => {
      socket.once("readable", () => done(socket.read(1) !== null));
      socket.once("close", () => done(false));
      socket.once("error", () => done(false));
    });
    if (isThere) return socket;
    socket.destroy();
    await sleep(TRY_MS);
  }
  throw new Error("The device's screen does not start");
}
