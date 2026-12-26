import type { Missing } from "../messages";

/** Something that this App needs is not on this computer. An agent reads what to do about it, and the page offers it. */
export class MissingError extends Error {
  readonly missing: Missing;
  constructor(what: string, steps?: string) {
    const ask = steps && `Please set up what the App “Android simulator” needs. ${what} ${steps}`;
    super(ask ? `${what}\nAsk the person whether they want this, which is written in their words:\n${ask}` : what);
    this.missing = { what, ask };
  }
}

/** The person decides, and does what is theirs alone. */
const CARE =
  "Look first at what is there already and how much room the disk has, tell me what you will install and how large it is, and begin only when I agree. Leave to me what needs my password, my account or my consent to a licence. Do this on the computer that the MCP server of this App runs on. At the end call its tool `simulator` to see that it works. Answer in the language that we speak in this chat.";

const PAGE = "https://developer.android.com/studio";
/** How to come by the programs that install the rest, on each system. */
const TOOLS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: `With Homebrew: \`brew install --cask android-commandlinetools\`, and \`brew install --cask temurin\` if there is no Java. Without it: Android Studio from ${PAGE}.`,
  win32: "`winget install Google.AndroidStudio`, and its first start installs the SDK.",
};
const OTHER = `Android Studio from ${PAGE}, or only its command line tools, in ~/Android/Sdk/cmdline-tools/latest, with Java.`;

/** An emulator is quick only with the image of the computer's own kind of processor. */
const emulator = (arch: string) => {
  const image = `system-images;android-36;google_apis;${arch === "arm64" ? "arm64-v8a" : "x86_64"}`;
  return `With \`sdkmanager\`, which is in cmdline-tools/latest/bin of the SDK (Android Studio installs it as "Android SDK Command-line Tools"): "platform-tools", "emulator" and "${image}", or a newer image. Then \`avdmanager create avd -n Pixel_9 -d pixel_9 -k "${image}"\`. The SDK's licences are for me to accept.`;
};

const PHONE =
  "If I would rather use a phone of mine, only the platform-tools are needed, and USB debugging on the phone.";

export const noSdk = (platform = process.platform, arch: string = process.arch) =>
  new MissingError(
    "There is no Android SDK on this computer.",
    `${TOOLS[platform] ?? OTHER} ${emulator(arch)} ${PHONE} ${CARE}`,
  );

/** `adb`: the SDK that is there. */
export const noDevice = (adb: string, arch: string = process.arch) =>
  new MissingError(
    "There is no Android emulator on this computer yet, and no device is connected.",
    `The SDK that is there has its adb at ${adb}. ${emulator(arch)} ${PHONE} ${CARE}`,
  );
