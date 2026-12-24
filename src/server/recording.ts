import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";

import { adb, shell } from "./devices";
import { ended } from "./run";
import { sdk } from "./sdk";

/** From this version of its programming interface on, Android records for as long as it is to. */
const ENDLESS = 34;
/** It says what is wrong within this time, or it records. */
const FAILS_MS = 700;

export type Recording = {
  /** It has stopped, by itself or because it was to. */
  ended: Promise<unknown>;
  /** Stops it, and brings the film to this computer. */
  save: (path: string) => Promise<void>;
};

/** Android's own recorder writes the film on the device. */
export async function recordOn(serial: string): Promise<Recording> {
  const file = `/data/local/tmp/android-simulator-${randomUUID()}.mp4`;
  const isEndless = Number(await shell(serial, "getprop ro.build.version.sdk")) >= ENDLESS;
  // It goes on for as long as somebody holds its input: when this program is ended hard it stops, and leaves no film.
  // The recorder itself is not in the background: there it would not hear that it is to stop.
  const stop = `exec 3<&0; { read x <&3; kill -INT $$ && [ "$x" != save ] && sleep 2 && rm -f ${file}; } >/dev/null 2>&1 &`;
  const command = `${stop} exec screenrecord ${isEndless ? "--time-limit 0 " : ""}${file}`;
  const child = spawn(sdk().adb, ["-s", serial, "shell", command]);
  child.stdin.on("error", () => {});
  const end = ended(child);
  const said = Promise.all([text(child.stdout), text(child.stderr)]);
  await Promise.race([end, sleep(FAILS_MS)]);
  if (child.exitCode !== null)
    throw new Error((await said).join("\n").trim().split("\n").at(-1) || "It does not record");
  return {
    ended: end,
    save: async (path) => {
      child.stdin.write("save\n");
      await end;
      await adb(serial, "pull", file, path);
      await shell(serial, `rm -f ${file}`);
    },
  };
}
