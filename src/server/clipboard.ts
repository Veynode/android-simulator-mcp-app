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
  const found = PROGRAMS[process.platform]?.find(({ get }) => Bun.which(get[0]!));
  if (!found) throw new Error("There is no program for this computer's clipboard: wl-clipboard or xclip is needed");
  return found;
}

// Else a Mac takes what is no English for something else.
const env = { ...process.env, LC_ALL: "en_US.UTF-8" };

/** The text in this computer's clipboard. */
export async function clipboard(): Promise<string> {
  return new Response(Bun.spawn(programs().get, { env, stderr: "ignore" }).stdout).text();
}

export async function setClipboard(text: string): Promise<void> {
  const child = Bun.spawn(programs().set, { env, stdin: new Blob([text]), stdout: "ignore", stderr: "ignore" });
  if ((await child.exited) !== 0) throw new Error("The text could not be copied");
}
