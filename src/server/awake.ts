import { spawn } from "node:child_process";

import { ended } from "./run";
import { sdk } from "./sdk";

/** A page that comes again by itself has done so by then. */
const LINGER_MS = 4000;

const SETTING = "global stay_on_while_plugged_in";
/** On a charger, on a computer, or charged without a cable. */
const ALWAYS = 7;
/**
 * Puts it back when the connection ends, whatever ended it: a device that is unplugged hangs up on what it runs for us,
 * which must not end it. Where it was so already, somebody else may have done it, who puts it back too.
 */
const KEEP = `trap '' HUP; was=$(settings get ${SETTING}); [ "$was" = ${ALWAYS} ] && exec cat; settings put ${SETTING} ${ALWAYS}; cat; if [ "$was" = null ]; then settings delete ${SETTING}; else settings put ${SETTING} "$was"; fi`;

type Kept = { end: () => void; ended: Promise<unknown> };

function keepOn(serial: string): Kept {
  const child = spawn(sdk().adb, ["-s", serial, "shell", KEEP], { stdio: ["pipe", "ignore", "ignore"] });
  child.stdin.on("error", () => {});
  return { end: () => void child.stdin.end(), ended: ended(child) };
}

/**
 * Devices that do not fall asleep while they are plugged in. scrcpy can do that too, but for each connection by itself:
 * the first that ends would put it back for all others.
 */
export class Awake {
  readonly #kept = new Map<string, Kept & { users: number }>();
  readonly #keep: (serial: string) => Kept;

  constructor(keep = keepOn) {
    this.#keep = keep;
  }

  /** Answers what to call when it is not needed any more. */
  hold(serial: string): () => void {
    const one = this.#kept.get(serial) ?? this.#begin(serial);
    one.users++;
    let isHeld = true;
    return () => {
      if (!isHeld) return;
      isHeld = false;
      one.users--;
      setTimeout(() => {
        if (one.users > 0) return;
        this.#forget(serial, one);
        one.end();
      }, LINGER_MS).unref();
    };
  }

  #begin(serial: string): Kept & { users: number } {
    const one = { users: 0, ...this.#keep(serial) };
    this.#kept.set(serial, one);
    // By itself, when the device was unplugged: it may be there again before the last page has left.
    void one.ended.then(() => this.#forget(serial, one));
    return one;
  }

  #forget(serial: string, one: Kept): void {
    if (this.#kept.get(serial) === one) this.#kept.delete(serial);
  }
}
