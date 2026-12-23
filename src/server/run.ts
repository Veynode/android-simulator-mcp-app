const TIMEOUT_MS = 20_000;

export class TimeoutError extends Error {}

const nameOf = (command: string[]) => command[0]!.split(/[\\/]/).at(-1)!;

/** Runs a program of the computer, with fixed arguments and never through a shell of its own. */
export async function run(command: string[], timeout = TIMEOUT_MS): Promise<string> {
  return new TextDecoder().decode(await runForBytes(command, timeout));
}

export async function runForBytes(command: string[], timeout = TIMEOUT_MS): Promise<Uint8Array<ArrayBuffer>> {
  const child = Bun.spawn(command, { stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout });
  const [said, wrong, code] = await Promise.all([
    new Response(child.stdout).bytes(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (child.signalCode) throw new TimeoutError(`${nameOf(command)} did not answer in ${timeout / 1000} seconds`);
  if (code !== 0) {
    const why = (wrong.trim() || new TextDecoder().decode(said).trim()).split("\n").at(-1);
    throw new Error(why || `${nameOf(command)} did not work`);
  }
  return said;
}
