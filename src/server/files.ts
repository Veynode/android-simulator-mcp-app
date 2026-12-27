import { constants, existsSync, mkdirSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, parse } from "node:path";

const TITLES = { screenshot: "Android Screenshot", recording: "Android Screen Recording", drawing: "Drawing" };
const ENDS = { screenshot: "png", recording: "mp4", drawing: "png" };

/** Not written yet, perhaps. */
const given = new Set<string>();

/**
 * Where a new file goes. The agent can read it there, but the system clears that folder by and by: `keep` is for
 * what the person wants to have.
 */
export function newFile(kind: keyof typeof TITLES, device: string, now = new Date(), end = ENDS[kind]): string {
  const folder = join(tmpdir(), "android-simulator-captures");
  mkdirSync(folder, { recursive: true });
  const two = (number: number) => String(number).padStart(2, "0");
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(two).join("-");
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join(".");
  const name = `${TITLES[kind]} - ${device.replaceAll(/[\\/:*?"<>|]/g, "-")} - ${date} at ${time}`;
  const path = (nth: number) => join(folder, `${name}${nth > 1 ? ` (${nth})` : ""}.${end}`);
  let nth = 1;
  while (existsSync(path(nth)) || given.has(path(nth))) nth++;
  given.add(path(nth));
  return path(nth);
}

/** Copies one of these to the person's downloads, or to the folder in SIMULATOR_FILES. Never over another file. */
export async function keep(path: string): Promise<string> {
  if (!given.has(path)) throw new Error("This was not captured here");
  const folder = process.env.SIMULATOR_FILES ?? join(homedir(), "Downloads");
  await mkdir(folder, { recursive: true });
  const { name, ext } = parse(path);
  for (let count = 1; ; count++) {
    const kept = join(folder, `${name}${count > 1 ? ` (${count})` : ""}${ext}`);
    try {
      await copyFile(path, kept, constants.COPYFILE_EXCL);
      return kept;
    } catch (error) {
      if ((error as { code?: string }).code !== "EEXIST") throw error;
    }
  }
}
