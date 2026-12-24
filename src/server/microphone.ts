import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import { adb } from "./devices";
import { ended } from "./run";
import { sdk } from "./sdk";

const SPEAKER = fileURLToPath(new URL("../../device/speak.jar", import.meta.url));
/** More than so many bytes on their way would be heard too late: a second of it. */
const MOST_WAITING = 43_000;

/** The microphone of a device, into which the person speaks from here (`device/Speak.java`). */
export class Microphone {
  readonly #child: ChildProcess;
  readonly ended: Promise<void>;

  private constructor(child: ChildProcess) {
    this.#child = child;
    this.ended = ended(child);
    child.stdin!.on("error", () => {});
  }

  static async open(serial: string): Promise<Microphone> {
    const file = `/data/local/tmp/android-simulator-${randomUUID()}.jar`;
    await adb(serial, "push", SPEAKER, file);
    const command = `CLASSPATH=${file} app_process / Speak; rm -f ${file}`;
    const child = spawn(sdk().adb, ["-s", serial, "shell", "-T", command], { stdio: ["pipe", "pipe", "pipe"] });
    const wrong = text(child.stderr);
    const microphone = new Microphone(child);
    for await (const line of createInterface(child.stdout)) if (line === "ready") return microphone;
    console.error(await wrong);
    throw new Error("Nobody can speak into this device's microphone from here: Android 13 or newer lets us");
  }

  /** `sound`: in base64. */
  say(sound: string): void {
    const { stdin } = this.#child;
    if (stdin?.writable && stdin.writableLength < MOST_WAITING) stdin.write(`${sound}\n`);
  }

  /** The device hears what is around it again. */
  close(): void {
    this.#child.stdin?.end();
    setTimeout(() => this.#child.kill(), 1000).unref();
  }
}
