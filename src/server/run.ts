import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";
import { buffer, text } from "node:stream/consumers";

const TIMEOUT_MS = 20_000;

export class TimeoutError extends Error {}

export const EXE = process.platform === "win32" ? ".exe" : "";

const nameOf = (command: string[]) => command[0]!.split(/[\\/]/).at(-1)!;

/** Runs a program of the computer, with fixed arguments and never through a shell of its own. */
export const run = async (command: string[], timeout = TIMEOUT_MS): Promise<string> =>
  (await runForBytes(command, timeout)).toString();

export async function runForBytes(command: string[], timeout = TIMEOUT_MS): Promise<Buffer> {
  const child = spawn(command[0]!, command.slice(1), { stdio: ["ignore", "pipe", "pipe"], timeout });
  const [[code], said, wrong] = await Promise.all([once(child, "close"), buffer(child.stdout), text(child.stderr)]);
  if (child.signalCode) throw new TimeoutError(`${nameOf(command)} did not answer in ${timeout / 1000} seconds`);
  if (code !== 0) {
    const why = (wrong.trim() || said.toString().trim()).split("\n").at(-1);
    throw new Error(why || `${nameOf(command)} did not work`);
  }
  return said;
}

/** However it ends, also when it could not begin. */
export const ended = (child: ChildProcess): Promise<void> =>
  new Promise((resolve) => void child.once("exit", () => resolve()).once("error", () => resolve()));

/** Where a program is that can be called by its name alone. */
export const which = (name: string): string | undefined =>
  (process.env.PATH ?? "")
    .split(delimiter)
    .flatMap((folder) => (folder ? [join(folder, name + EXE)] : []))
    .find((file) => {
      try {
        accessSync(file, constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
