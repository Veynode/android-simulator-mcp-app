import { randomUUID } from "node:crypto";

import { adb, shell } from "./devices";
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
  const child = Bun.spawn([sdk().adb, "-s", serial, "shell", command], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  const said = Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  await Promise.race([child.exited, Bun.sleep(FAILS_MS)]);
  if (child.exitCode !== null)
    throw new Error((await said).join("\n").trim().split("\n").at(-1) || "It does not record");
  return {
    ended: child.exited,
    save: async (path) => {
      void child.stdin.write("save\n");
      void child.stdin.flush();
      await child.exited;
      await adb(serial, "pull", file, path);
      await shell(serial, `rm -f ${file}`);
    },
  };
}
