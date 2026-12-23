import { existsSync, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const TITLES = { screenshot: "Android Screenshot", recording: "Android Screen Recording", drawing: "Drawing" };
const ENDS = { screenshot: "png", recording: "mp4", drawing: "png" };

/** Not written yet, perhaps. */
const given = new Set<string>();

/**
 * Where a new file goes. Those the person asks for go to the desktop, or to the folder in SIMULATOR_FILES. A drawing is
 * for the agent to read, and is not kept.
 */
export function newFile(kind: keyof typeof TITLES, device: string, now = new Date()): string {
  const folder =
    kind === "drawing"
      ? join(tmpdir(), "android-simulator-drawings")
      : (process.env.SIMULATOR_FILES ?? join(homedir(), "Desktop"));
  mkdirSync(folder, { recursive: true });
  const two = (number: number) => String(number).padStart(2, "0");
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(two).join("-");
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join(".");
  const name = `${TITLES[kind]} - ${device.replaceAll(/[\\/:*?"<>|]/g, "-")} - ${date} at ${time}`;
  const path = (nth: number) => join(folder, `${name}${nth > 1 ? ` (${nth})` : ""}.${ENDS[kind]}`);
  let nth = 1;
  while (existsSync(path(nth)) || given.has(path(nth))) nth++;
  given.add(path(nth));
  return path(nth);
}
