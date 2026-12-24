import { spawn } from "node:child_process";
import { once } from "node:events";
import { text } from "node:stream/consumers";

import { which } from "./run";

const PROGRAMS: Partial<Record<NodeJS.Platform, { get: string[]; set: string[] }[]>> = {
  darwin: [{ get: ["pbpaste"], set: ["pbcopy"] }],
  win32: [
    {
      get: ["powershell", "-NoProfile", "-Command", "Get-Clipboard -Raw"],
      set: ["powershell", "-NoProfile", "-Command", "Set-Clipboard -Value ([Console]::In.ReadToEnd())"],
    },
  ],
  linux: [
    { get: ["wl-paste", "--no-newline"], set: ["wl-copy"] },
    { get: ["xclip", "-selection", "clipboard", "-o"], set: ["xclip", "-selection", "clipboard"] },
  ],
};

function programs() {
  const found = PROGRAMS[process.platform]?.find(({ get }) => which(get[0]!));
  if (!found) throw new Error("There is no program for this computer's clipboard: wl-clipboard or xclip is needed");
  return found;
}

// Else a Mac takes what is no English for something else.
const env = { ...process.env, LC_ALL: "en_US.UTF-8" };

/** The text in this computer's clipboard. */
export async function clipboard(): Promise<string> {
  const [program = "", ...args] = programs().get;
  return text(spawn(program, args, { env, stdio: ["ignore", "pipe", "ignore"] }).stdout);
}

export async function setClipboard(words: string): Promise<void> {
  const [program = "", ...args] = programs().set;
  const child = spawn(program, args, { env, stdio: ["pipe", "ignore", "ignore"] });
  child.stdin.on("error", () => {}).end(words);
  const [code] = await once(child, "exit");
  if (code !== 0) throw new Error("The text could not be copied");
}
