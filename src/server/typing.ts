import { setTimeout as sleep } from "node:timers/promises";

import * as control from "./control";
import * as keyboard from "./keyboard";

/** An app gets letters, keys and what is pasted on ways of their own: so far apart none overtakes another. */
const APART_MS = 100;
/** Letters and keys go through the device's keyboard, which can take its time, and what is pasted does not. */
const KEYBOARD_MS = 300;
/** The person may have changed to another keyboard since. */
const KNOWN_MS = 2000;

const KEY: Record<string, number> = { "\n": 66, "\b": 67 };

type Kind = "letters" | "key" | "paste";
type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };
type Device = { leavesLetters: () => Promise<boolean>; untilRead: (at: number) => Promise<void> };

export const onDevice = (serial: string): Device => ({
  leavesLetters: () => keyboard.leavesLetters(serial),
  untilRead: (at) => keyboard.untilRead(serial, at),
});

/** Without the letters that are taken away again. Others, as emoji, can be of several parts: the device knows of them. */
function withoutTaken(text: string): string {
  const less = text.replace(/[\p{L}\p{N}\p{P}\p{Zs}][\b]/gu, "");
  return less === text ? text : withoutTaken(less);
}

/** Writes on a device, one thing after the other. */
export class Typing {
  readonly #say: (message: Buffer) => void;
  readonly #device: Device;
  readonly #clock: Clock;
  readonly #pastedFrom: number;
  #line: Promise<void> | undefined;
  #last: Kind = "letters";
  #at = -Infinity;
  /** The last in the line, while it waits: what is typed meanwhile goes with it. */
  #next: { text: string; done: Promise<void> } | undefined;
  #known: { leaves: Promise<boolean>; at: number } | undefined;

  /** `pastedFrom`: so many letters or more are pasted, and do not go as keys. */
  constructor(
    say: (message: Buffer) => void,
    device: Device,
    clock: Clock = { now: () => performance.now(), sleep },
    pastedFrom = Infinity,
  ) {
    this.#pastedFrom = pastedFrom;
    this.#say = say;
    this.#device = device;
    this.#clock = clock;
  }

  /** Until everything is written, while there is something to write. */
  get busy(): Promise<void> | undefined {
    return this.#line;
  }

  /** `\n` and `\b` are the keys for a new line and for taking the last letter away. */
  write(text: string): Promise<void> {
    const hasLines = text.includes("\n");
    if (this.#next && !hasLines) {
      this.#next.text += text;
      return this.#next.done;
    }
    const mine = { text, done: Promise.resolve() };
    this.#next = hasLines ? undefined : mine;
    mine.done = this.#add(async () => {
      await this.#settle();
      if (this.#next === mine) this.#next = undefined;
      await this.#write(withoutTaken(mine.text));
    });
    return mine.done;
  }

  press(messages: Buffer[]): Promise<void> {
    this.#next = undefined;
    return this.#add(() => this.#send("key", messages));
  }

  async #write(text: string): Promise<void> {
    // Lines that have to be pasted stay in one piece: a key for a new line can send a message.
    const parts = control.hasKeys(text) || text.includes("\b") ? text.match(/[^\n\b]+|[\n\b]/g) : [text];
    for (const part of parts ?? []) {
      const code = KEY[part];
      if (code !== undefined) await this.#send("key", control.press(code));
      else if (part.length < this.#pastedFrom && control.hasKeys(part) && (await this.#leavesLetters()))
        await this.#send("letters", control.letters(part));
      else await this.#send("paste", [control.paste(part)]);
    }
  }

  #leavesLetters(): Promise<boolean> {
    const now = this.#clock.now();
    // A device that does not answer gets them as any other.
    if (!this.#known || now - this.#known.at > KNOWN_MS)
      this.#known = { leaves: this.#device.leavesLetters().catch(() => true), at: now };
    return this.#known.leaves;
  }

  #add(work: () => Promise<void>): Promise<void> {
    const mine = (this.#line ?? Promise.resolve()).then(work);
    const line = mine
      .catch(() => {})
      .then(() => {
        if (this.#line === line) this.#line = undefined;
      });
    this.#line = line;
    return mine;
  }

  /** Until the app has what was pasted last. Two are apart too, else the first one's reading could pass for the next's. */
  async #settle(): Promise<void> {
    if (this.#last !== "paste") return;
    await this.#device.untilRead(this.#at).catch(() => {});
    await this.#apart();
  }

  async #apart(ms = APART_MS): Promise<void> {
    const wait = this.#at + ms - this.#clock.now();
    if (wait > 0) await this.#clock.sleep(wait);
  }

  async #send(kind: Kind, messages: Buffer[]): Promise<void> {
    await this.#settle();
    if (this.#last !== kind) await this.#apart(kind === "paste" ? KEYBOARD_MS : APART_MS);
    for (const message of messages) this.#say(message);
    this.#last = kind;
    this.#at = this.#clock.now();
    // A keyboard that has begun a word loses its place when some of it is pasted: what follows soon is pasted too.
    if (kind === "paste") this.#known = { leaves: Promise.resolve(false), at: this.#at };
  }
}
