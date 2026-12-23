import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const EXE = process.platform === "win32" ? ".exe" : "";

/** Where Android Studio and Homebrew put the SDK. */
const USUAL = [
  join(homedir(), "Library/Android/sdk"),
  join(homedir(), "Android/Sdk"),
  join(process.env.LOCALAPPDATA ?? homedir(), "Android/Sdk"),
  "/opt/homebrew/share/android-commandlinetools",
  "/usr/local/share/android-commandlinetools",
];

export type Sdk = { adb: string; emulator: string | undefined };

/** Android's programs. Asked each time: the person may install them while this runs. */
export function sdk(): Sdk {
  const { ANDROID_HOME, ANDROID_SDK_ROOT } = process.env;
  const inPath = Bun.which("adb");
  const roots = [ANDROID_HOME, ANDROID_SDK_ROOT, ...USUAL, inPath ? dirname(dirname(realpathSync(inPath))) : ""];
  const find = (path: string) =>
    roots.flatMap((root) => (root ? [join(root, path + EXE)] : [])).find((file) => existsSync(file));
  const adb = inPath ?? find("platform-tools/adb");
  if (!adb) throw new Error("There is no Android SDK on this computer. Android Studio installs it.");
  return { adb, emulator: find("emulator/emulator") ?? Bun.which("emulator") ?? undefined };
}
