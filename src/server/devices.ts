import { spawn } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type { Device, Rotation, Screen } from "../messages";
import { run } from "./run";
import { sdk } from "./sdk";

/** `serial`: what adb calls it, once it runs. */
export type Known = Device & { serial?: string };

const START_MS = 300_000;
const ANSWER_MS = 20_000;
const LOOK_MS = 700;
/** An app that turns with the device has done so after this. */
const TURN_MS = 2500;
/** One that is asked for its name while it starts or ends may never answer. */
const NAME_MS = 3000;

type Options = { timeout: number };
export function adb(serial: string, ...args: [Options, ...string[]] | string[]): Promise<string> {
  const [first, ...others] = args;
  if (typeof first === "object") return run([sdk().adb, "-s", serial, ...(others as string[])], first.timeout);
  return run([sdk().adb, "-s", serial, ...(args as string[])]);
}
export const shell = (serial: string, command: string) => adb(serial, "shell", command);

const nameOf = (avd: string) => avd.replaceAll("_", " ");

/** All there are: the emulators that were made here, and what is connected. Those that run come first. */
export async function devices(): Promise<Known[]> {
  const { adb: program, emulator } = sdk();
  const [avds, connected] = await Promise.all([
    emulator ? run([emulator, "-list-avds"]).then(avdsIn) : [],
    run([program, "devices", "-l"]).then(connectedIn),
  ]);
  const running = await Promise.all(
    connected.map((one) => look(one.serial, one.model).catch(() => answered.get(one.serial))),
  );
  const known = running.filter((one) => one !== undefined);
  const off = avds.filter((avd) => !known.some(({ id }) => id === `avd:${avd}`));
  return [
    ...known,
    ...off.map((avd) => ({
      id: `avd:${avd}`,
      name: nameOf(avd),
      system: systemOf(avd),
      running: false,
      isReal: false,
    })),
  ];
}

/** What each has said of itself last: one that is too busy to answer is still there. */
const answered = new Map<string, Known>();

async function look(serial: string, model: string): Promise<Known> {
  const [version, avd] = await Promise.all([
    run([sdk().adb, "-s", serial, "shell", "getprop ro.build.version.release"], NAME_MS),
    // Its first line is the name, the second only says OK.
    serial.startsWith("emulator-")
      ? run([sdk().adb, "-s", serial, "emu", "avd", "name"], NAME_MS).then((said) => said.split(/\r?\n/)[0]!.trim())
      : undefined,
  ]);
  const known = {
    id: avd ? `avd:${avd}` : `device:${serial}`,
    name: avd ? nameOf(avd) : model,
    system: `Android ${version.trim()}`,
    running: true,
    isReal: !avd,
    serial,
  };
  answered.set(serial, known);
  return known;
}

/** What `emulator -list-avds` says. It may put news of its own between the names. */
export const avdsIn = (said: string): string[] => said.split(/\r?\n/).filter((line) => /^[\w.-]+$/.test(line));

/** What `adb devices -l` says, without those that it cannot use: not allowed yet, or not there any more. */
export function connectedIn(said: string): { serial: string; model: string }[] {
  return said.split(/\r?\n/).flatMap((line) => {
    const [, serial, more] = /^(\S+)\s+device\b(.*)$/.exec(line) ?? [];
    if (serial === undefined) return [];
    const model = /\bmodel:(\S+)/.exec(more!)?.[1]?.replaceAll("_", " ");
    return [{ serial, model: model ?? serial }];
  });
}

function systemOf(avd: string): string {
  try {
    const { ANDROID_AVD_HOME, ANDROID_USER_HOME } = process.env;
    const folder = ANDROID_AVD_HOME ?? join(ANDROID_USER_HOME ?? join(homedir(), ".android"), "avd");
    return systemIn(readFileSync(join(folder, `${avd}.ini`), "utf8"));
  } catch {
    return "Android";
  }
}

/** In an emulator's file stands only the number of the programming interface. */
export function systemIn(ini: string): string {
  const api = Number(/^target=android-(\d+)/m.exec(ini)?.[1]);
  if (!api) return "Android";
  return `Android ${api >= 33 ? api - 20 : ({ 32: "12", 31: "12", 30: "11", 29: "10", 28: "9" }[api] ?? `API ${api}`)}`;
}

/**
 * The emulator that runs already, where `wanted` would be started beside it unasked: each takes much of the computer.
 * One that another chat uses only where all are. A connected phone takes none of the computer.
 */
export function inPlaceOf(
  all: Known[],
  wanted: Known,
  another = false,
  isUsed: (id: string) => boolean = () => false,
): Known | undefined {
  if (another || wanted.running) return undefined;
  const running = all.filter((one) => one.running && !one.isReal);
  return running.find((one) => !isUsed(one.id)) ?? running[0];
}

/** Emulators that were started here and are not ready yet: when, and why they have ended if they did. */
const starting = new Map<string, { begun: number; whyEnded: () => string }>();
/** Whether an emulator that was begun so long ago is still on its way. */
export const isOnItsWay = (whyEnded: string, age: number): boolean => whyEnded === "" && age <= START_MS;
/** It was started here, and is not ready yet. Nobody may have asked about it since it ended. */
export function isStarting(id: string): boolean {
  const one = starting.get(id);
  return one !== undefined && isOnItsWay(one.whyEnded(), Date.now() - one.begun);
}

/**
 * Starts an emulator without a window of its own, and answers whether it can be used now. That may take minutes, and
 * hosts wait for a tool for one only: so it answers before, and is asked again. It goes on when this server ends.
 */
export async function start(id: string): Promise<boolean> {
  const known = (await devices()).find((one) => one.id === id);
  if (!known) throw new Error("This emulator is not there any more");
  // Nobody may have waited for an earlier one to the end.
  if (!known.running && !isStarting(id))
    starting.set(id, { begun: Date.now(), whyEnded: launch(id.slice("avd:".length)) });
  const until = Date.now() + ANSWER_MS;
  while (Date.now() < until) {
    const { serial } = (await devices().catch(() => [])).find((one) => one.id === id) ?? {};
    if (serial !== undefined && (await isReady(serial))) {
      starting.delete(id);
      return true;
    }
    const one = starting.get(id);
    const why = one?.whyEnded() ?? "";
    const isLate = one !== undefined && Date.now() - one.begun > START_MS;
    if (why || isLate) {
      starting.delete(id);
      throw new Error(why || "The emulator takes too long to start");
    }
    await sleep(LOOK_MS);
  }
  return false;
}

/** Answers why it has ended, or nothing while it runs. */
function launch(avd: string): () => string {
  const { emulator } = sdk();
  if (emulator === undefined) throw new Error("The Android SDK on this computer has no emulator");
  const log = join(mkdtempSync(join(tmpdir(), "android-simulator-")), "start.log");
  const out = openSync(log, "w");
  // Without a window it would leave the graphics card alone, and draw a few pictures a second.
  const hasCard = process.platform !== "linux" || (process.env.DISPLAY ?? process.env.WAYLAND_DISPLAY) !== undefined;
  const args = ["-avd", avd, "-no-window", "-no-boot-anim", ...(hasCard ? ["-gpu", "host"] : [])];
  const child = spawn(emulator, args, { stdio: ["ignore", out, out], detached: true });
  closeSync(out);
  child.unref();
  return () => {
    if (child.exitCode === null && child.signalCode === null) return "";
    const lines = readFileSync(log, "utf8").split(/\r?\n/);
    const why = lines.findLast((line) => /\b(ERROR|FATAL)\b/.test(line));
    return why?.replace(/^[^|]*\|\s*/, "") ?? "The emulator ended before it was ready";
  };
}

async function isReady(serial: string): Promise<boolean> {
  const said = await shell(serial, "getprop sys.boot_completed").catch(() => "");
  return said.trim() === "1";
}

const screen = (serial: string) =>
  shell(serial, "wm size; wm density; dumpsys window displays | grep -E 'mCurrentRotation|mRotation='");

/** How large its screen is in dp, and how it is turned. */
export const screenOf = async (serial: string): Promise<Screen> => screenIn(await screen(serial));

/** The same in pixels. */
export const pixelsOf = async (serial: string): Promise<Pixels> => pixelsIn(await screen(serial));

/** `scale`: how many pixels a dp has. Width and height are of the screen when it is not turned. */
export type Pixels = { width: number; height: number; scale: number; rotation: Rotation };

/** What a person has changed stands below what it was made with, and counts. */
export function pixelsIn(said: string): Pixels {
  const size = [...said.matchAll(/size: (\d+)x(\d+)/g)].at(-1);
  const density = Number([...said.matchAll(/density: (\d+)/g)].at(-1)?.[1] ?? 160);
  if (!size) throw new Error("The device does not say how large its screen is");
  const turned = /mCurrentRotation=ROTATION_(\d+)/.exec(said)?.[1];
  const rotation = turned === undefined ? Number(/\bmRotation=(\d)/.exec(said)?.[1] ?? 0) : Number(turned) / 90;
  return {
    width: Number(size[1]),
    height: Number(size[2]),
    scale: density / 160,
    rotation: rotation as Rotation,
  };
}

export function screenIn(said: string): Screen {
  const { width, height, scale, rotation } = pixelsIn(said);
  return { width: Math.round(width / scale), height: Math.round(height / scale), rotation };
}

export const rotationOf = async (serial: string): Promise<Rotation> => (await screenOf(serial)).rotation;

/**
 * Turns it, and answers whether what is open has turned too: an app may allow one way only.
 * `isWanted`: it is no use to wait for it any longer when not.
 */
export async function turnTo(serial: string, to: Rotation, isWanted = () => true): Promise<boolean> {
  await shell(serial, `settings put system accelerometer_rotation 0; settings put system user_rotation ${to}`);
  const until = Date.now() + TURN_MS;
  while (isWanted() && Date.now() < until) {
    await sleep(100);
    if ((await rotationOf(serial)) === to) return true;
  }
  return false;
}

/**
 * The device an agent means: by its name, id or serial, else the only one that runs: with several, the one used last may
 * be that of another chat.
 */
export function pick(all: Known[], wanted: string | undefined): Known {
  const names = all.map(({ name }) => name).join(", ") || "none";
  if (wanted !== undefined) {
    const plain = (text: string) =>
      text
        .replaceAll(/[\s_]+/g, " ")
        .trim()
        .toLowerCase();
    const found =
      all.find(({ id, serial }) => id === wanted || serial === wanted) ??
      all.find(({ name }) => plain(name) === plain(wanted));
    if (!found) throw new Error(`There is no device “${wanted}”. There are: ${names}`);
    return found;
  }
  const running = all.filter((one) => one.running);
  const [found] = running;
  if (!found) throw new Error(`No device runs. The tool \`simulator\` with one of these starts it: ${names}`);
  if (running.length === 1) return found;
  const those = running.map(({ name, serial }) => (serial ? `${name} (${serial})` : name)).join(", ");
  throw new Error(`Several run, and some may be in use by others. Say which one with \`device\`: ${those}`);
}
