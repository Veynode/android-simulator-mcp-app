import * as control from "./control";

/** An app gets letters, keys and what is pasted on ways of their own: so far apart none overtakes another. */
const APART_MS = 100;
/** What is pasted is read by the app within this. The next one would take its place in the clipboard before. */
const PASTED_MS = 400;

const KEY: Record<string, number> = { "\n": 66, "\b": 67 };

type Kind = "letters" | "key" | "paste";
type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };

/** Writes on a device, one thing after the other. */
export class Typing {
  readonly #say: (message: Buffer) => void;
  readonly #clock: Clock;
  #line: Promise<unknown> = Promise.resolve();
  #last: Kind = "letters";
  #at = -Infinity;

  constructor(say: (message: Buffer) => void, clock: Clock = { now: () => performance.now(), sleep: Bun.sleep }) {
    this.#say = say;
    this.#clock = clock;
  }

  /** `\n` and `\b` are the keys for a new line and for taking the last letter away. */
  write(text: string): Promise<void> {
    if (!control.hasKeys(text)) return this.#add("paste", () => [control.paste(text)]);
    let last = Promise.resolve();
    for (const part of text.match(/[^\n\b]+|[\n\b]/g) ?? []) {
      const code = KEY[part];
      last = code === undefined ? this.#add("letters", () => control.letters(part)) : this.press(control.press(code));
    }
    return last;
  }

  press(messages: Buffer[]): Promise<void> {
    return this.#add("key", () => messages);
  }

  #add(kind: Kind, messages: () => Buffer[]): Promise<void> {
    const mine = this.#line.then(async () => {
      const apart = this.#last === "paste" ? PASTED_MS : this.#last === kind ? 0 : APART_MS;
      const wait = this.#at + apart - this.#clock.now();
      if (wait > 0) await this.#clock.sleep(wait);
      for (const message of messages()) this.#say(message);
      this.#last = kind;
      this.#at = this.#clock.now();
    });
    this.#line = mine.catch(() => {});
    return mine;
  }
}
