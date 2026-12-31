import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";

import { type Box, type Element, KEY, type Rotation } from "../messages";
import { quoted } from "../quoted";
import * as control from "./control";
import { adb, type Known, pixelsOf, rotationOf, shell, turnTo } from "./devices";
import { elementsOf } from "./elements";
import { type Size, smaller } from "./picture";
import { runForBytes, TimeoutError } from "./run";
import { Scrcpy } from "./scrcpy";
import { sdk } from "./sdk";
import { onDevice, Typing } from "./typing";

const FRAME_MS = 16;
const SWIPE_S = 0.3;
const PINCH_S = 0.5;
/** The fingers of a pinch are so far from its middle at most, of the screen's shorter side. */
const REACH = 0.35;
/** What a step begins has begun after this, and one window has the focus after that at the latest. */
const BEGIN_MS = 300;
const FOCUS_MS = 3000;
const LOOK_MS = 150;
/** Who asks gives up after a minute: a call begins no step that would not be over well before. */
const BUDGET_MS = 45_000;
/** From so many letters on they are pasted: a device that is busy loses or mixes up some of so many keys. */
const PASTED_FROM = 41;
/** A field that was tapped has its keyboard by then, if it shows one. */
const KEYBOARD_MS = 2500;
/** An app that has only just opened may have nothing on its screen yet. */
const EMPTY_TRIES = 3;
const EMPTY_MS = 700;
/** So long the way for touches is kept for the next steps: a new one takes a second or more. */
const KEEP_MS = 60_000;

const NAMED = {
  return: 66,
  escape: 111,
  delete: 67,
  tab: 61,
  space: 62,
  right: 22,
  left: 21,
  down: 20,
  up: 19,
  enter: 66,
} as const;
const PRESSED = {
  back: KEY.back,
  home: KEY.home,
  recents: KEY.recents,
  power: KEY.power,
  "volume-up": KEY.volumeUp,
  "volume-down": KEY.volumeDown,
} as const;
const keysOf = <Name extends string>(names: Record<Name, unknown>) => Object.keys(names) as [Name, ...Name[]];

const point = z.array(z.number()).length(2);

/** One thing an agent does. Exactly one of those that are no detail of another. */
export const STEP = z
  .object({
    tap: z.union([z.string(), point]).optional().describe("A label or a resource-id from `look`, or [x, y]"),
    hold: z.number().min(0).max(10).optional().describe("Seconds that a tap is held"),
    swipe: z.array(z.number()).length(4).optional().describe("[from x, from y, to x, to y]"),
    seconds: z.number().min(0.05).max(10).optional().describe("How long the swipe takes"),
    pinch: point.optional().describe("The middle of two fingers"),
    scale: z.number().min(0.1).max(10).optional().describe("Of a pinch: over 1 zooms in"),
    type: z.string().optional().describe("Text for the field that has the focus"),
    key: z.enum(keysOf(NAMED)).optional(),
    press: z
      .enum([...keysOf(PRESSED), "notifications", "appearance"])
      .optional()
      .describe("`power` locks or wakes, `appearance` is dark mode"),
    turn: z.enum(["left", "right"]).optional(),
    open: z
      .string()
      .optional()
      .describe("An app's package, an address, or the path of a built .apk to install and start"),
    wait: z.number().min(0).max(30).optional().describe("Seconds. Each step already waits until the screen is at rest"),
  })
  .strict();
export type Step = z.infer<typeof STEP>;

type Shown = Known & { serial: string };
type Answer = { text: string; picture?: string; failed: boolean };
/** The screen in dp, as it is seen. `pixels`: how many a dp has. */
type Room = { size: Size; pixels: number };
/** And what is on it. */
export type Seen = Room & { app: string; boxes: { element: Element; box: Box }[] };
type Hand = Pick<Scrcpy, "say" | "close"> & { typing: Typing };

/** What an agent sees and does on a device. */
export class Agent {
  /** By the serial: until what was asked for last is done. */
  readonly #last = new Map<string, Promise<unknown>>();
  readonly #hands = new Map<string, { hand: Promise<Hand>; idle?: Timer }>();

  look(shown: Shown, picture: boolean, signal?: AbortSignal): Promise<Answer> {
    return this.act(shown, [], picture, signal);
  }

  /** The steps in their order, up to the first that fails, and what is on the screen then. */
  act(shown: Shown, steps: Step[], picture: boolean, signal?: AbortSignal): Promise<Answer> {
    // Two at once would touch the same screen, each in the middle of what the other does.
    const before = this.#last.get(shown.serial) ?? Promise.resolve();
    // What is waited for here takes of the call's time too.
    const arrived = Date.now();
    const mine = before.then(() => this.#act(shown, steps, picture, arrived, signal));
    this.#last.set(
      shown.serial,
      mine.catch(() => {}),
    );
    return mine;
  }

  /** `signal`: who asked does not wait for it any more, and the next one may. */
  async #act(shown: Shown, steps: Step[], picture: boolean, arrived: number, signal?: AbortSignal): Promise<Answer> {
    const { serial } = shown;
    let seen: Seen | undefined;
    let wrong = "";
    let late = "";
    let done = 0;
    for (const [i, step] of steps.entries()) {
      signal?.throwIfAborted();
      if (!fitsIn(step, Date.now() - arrived)) {
        late = outOfTime(done, steps.length);
        break;
      }
      try {
        // Where something is has to be known only then, and it may have moved.
        if (typeof step.tap === "string") seen ??= await see(serial);
        const room = seen ?? (step.tap || step.swipe || step.pinch ? await roomOf(serial) : undefined);
        await take(step, { serial, seen, room, hand: () => this.#hand(serial), signal });
        done++;
        // What was seen before the step is old, also when the wait below fails.
        seen = undefined;
        const next = steps[i + 1];
        if (next && isKeys(step) && isKeys(next)) continue;
        await rest(serial);
        if (next && isKeys(next)) await untilKeyboard(serial);
      } catch (error) {
        signal?.throwIfAborted();
        if (done <= i)
          wrong = `Step ${i + 1} of ${steps.length} did not work, and none after it was done: ${messageOf(error)}`;
        // After the last one there is nothing to stop: reading the screen says what is wrong.
        else if (done < steps.length)
          wrong = `${done} of ${steps.length} steps were done, and none after them: ${messageOf(error)}`;
        break;
      }
    }
    signal?.throwIfAborted();
    try {
      seen ??= await see(serial);
    } catch (error) {
      const unread =
        !wrong && done > 0
          ? `${done} of ${steps.length} steps were done, but the screen could not be read. Look again before repeating any: ${messageOf(error)}`
          : messageOf(error);
      const why = [wrong, late, unread].filter(Boolean).join("\n\n");
      return { text: why, failed: wrong !== "" || !picture, ...(picture && { picture: await pictureOf(serial) }) };
    }
    return {
      text: [wrong, late, describeScreen(shown, seen)].filter(Boolean).join("\n\n"),
      failed: wrong !== "",
      ...(picture && { picture: await pictureOf(serial, seen.size) }),
    };
  }

  async close(): Promise<void> {
    const all = [...this.#hands.values()];
    this.#hands.clear();
    for (const { idle } of all) clearTimeout(idle);
    await Promise.allSettled(all.map(async ({ hand }) => (await hand).close()));
  }

  #hand(serial: string): Promise<Hand> {
    let one = this.#hands.get(serial);
    if (!one) {
      const started = Scrcpy.start(serial, { hasVideo: false });
      const hand = started.then((way) => ({
        say: (message: Buffer) => way.say(message),
        close: () => way.close(),
        typing: new Typing((message) => way.say(message), onDevice(serial), undefined, PASTED_FROM),
      }));
      const mine: { hand: Promise<Hand>; idle?: Timer } = { hand };
      const forget = () => this.#hands.get(serial) === mine && this.#hands.delete(serial);
      started.then((way) => way.ended.then(forget), forget);
      this.#hands.set(serial, (one = mine));
    }
    const { hand } = one;
    clearTimeout(one.idle);
    one.idle = setTimeout(() => {
      this.#hands.delete(serial);
      void hand.then(
        (idle) => idle.close(),
        () => {},
      );
    }, KEEP_MS);
    return hand;
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const isKeys = ({ type, key }: Step) => type !== undefined || key !== undefined;

/** Whether a step may still be begun, so long after the call arrived. */
export const fitsIn = ({ wait = 0 }: Step, spent: number): boolean => spent + wait * 1000 < BUDGET_MS;

const outOfTime = (done: number, of: number) =>
  done === 0
    ? `None of the ${of} steps was done: there was no time left in this call. Call again.`
    : `Steps 1 to ${done} of ${of} were done. A call has about ${BUDGET_MS / 1000} seconds: call again with the steps from ${done + 1} on.`;

/** Until what was begun is there: the same window has the focus twice. Reading the screen waits for the rest. */
async function rest(serial: string): Promise<void> {
  await pause(BEGIN_MS);
  const until = Date.now() + FOCUS_MS;
  let last = "";
  while (Date.now() < until) {
    const now = /mCurrentFocus=(Window\{.*\})/.exec(await shell(serial, "dumpsys window displays"))?.[1] ?? "";
    if (now !== "" && now === last) return;
    last = now;
    await pause(LOOK_MS);
  }
}

/** Until the keyboard writes into a field: it can be on the screen before, and what is typed then is lost. */
async function untilKeyboard(serial: string): Promise<void> {
  const until = Date.now() + KEYBOARD_MS;
  let times = 0;
  while (Date.now() < until && times < 2) {
    const said = await shell(serial, "dumpsys input_method");
    const isReady = said.includes("mIsInputViewShown=true") && /mServedInputConnection=(?!null)/.test(said);
    times = isReady ? times + 1 : 0;
    if (times < 2) await pause(LOOK_MS);
  }
}

async function roomOf(serial: string): Promise<Room> {
  const { width, height, scale, rotation } = await pixelsOf(serial);
  const [across, down] = rotation % 2 === 1 ? [height, width] : [width, height];
  return { size: { width: Math.round(across / scale), height: Math.round(down / scale) }, pixels: scale };
}

async function see(serial: string): Promise<Seen> {
  let found = await elementsOf(serial);
  for (let i = 1; i < EMPTY_TRIES && found.elements.length === 0; i++) {
    await pause(EMPTY_MS);
    found = await elementsOf(serial);
  }
  const { elements, app, size } = found;
  const { pixels } = await roomOf(serial);
  const [width, height] = [size.width / pixels, size.height / pixels];
  const boxes = elements.map((element) => ({
    element,
    box: { x: element.x * width, y: element.y * height, width: element.width * width, height: element.height * height },
  }));
  return { app, size: { width: Math.round(width), height: Math.round(height) }, pixels, boxes };
}

/**
 * The tree of what is on the screen, a line for each thing, further in than what it is in: what it is, its label, x, y,
 * width and height, what it holds, and what is true of it.
 */
export function describeScreen({ name, system, serial }: Shown, { app, size, boxes }: Seen): string {
  const lines = boxes.map(({ element: { kind, label, value, id, depth, states }, box }) => {
    const at = [box.x, box.y, box.width, box.height].map(Math.round).join(",");
    const called = label ? ` ${quoted(label)}` : id ? ` (${quoted(id).slice(1, -1)})` : "";
    const holds = value ? ` = ${quoted(value)}` : "";
    return `${"  ".repeat(depth)}${kind}${called} ${at}${holds}${states.length > 0 ? ` (${states.join(", ")})` : ""}`;
  });
  const about = `${name}, ${system}, ${serial}: ${app || "no app"}, ${size.width} × ${size.height}`;
  return [about, ...(lines.length > 0 ? lines : ["It says nothing of what is on the screen: ask for a picture"])].join(
    "\n",
  );
}

/** The middle of the one thing that is called so. */
export function middleOf(name: string, boxes: Seen["boxes"]): [number, number] {
  const plain = (text: string) => text.replaceAll(/\s+/g, " ").trim().toLowerCase();
  const wanted = plain(name);
  // Every label begins with nothing.
  if (wanted === "") throw new Error("Say what to tap");
  const ways: ((label: string) => boolean)[] = [
    (label) => label === name,
    (label) => plain(label) === wanted,
    // Not in its middle: that finds a word in a sentence.
    (label) => plain(label).startsWith(wanted),
  ];
  for (const isIt of ways) {
    const found = boxes
      .filter(({ element: { label, id = "" } }) => isIt(label) || id === name)
      .toSorted((a, b) => a.box.width * a.box.height - b.box.width * b.box.height);
    const [first] = found;
    if (!first) continue;
    const { x, y, width, height } = first.box;
    const [across, down] = [x + width / 2, y + height / 2];
    // A row and the text in it are one.
    const others = found.filter(
      ({ box }) => across < box.x || across > box.x + box.width || down < box.y || down > box.y + box.height,
    );
    if (others.length === 0) return [across, down];
    const places = [first, ...others].map(
      ({ box }) => `[${Math.round(box.x + box.width / 2)}, ${Math.round(box.y + box.height / 2)}]`,
    );
    throw new Error(`More than one thing is called “${name}”. Tap one of ${places.join(", ")}`);
  }
  throw new Error(`Nothing on the screen is called “${name}”`);
}

type Means = {
  serial: string;
  seen: Seen | undefined;
  room: Room | undefined;
  hand: () => Promise<Hand>;
  signal: AbortSignal | undefined;
};

async function take(step: Step, { serial, seen, room, hand, signal }: Means): Promise<void> {
  const what = (["tap", "swipe", "pinch", "type", "key", "press", "turn", "open", "wait"] as const).filter(
    (one) => step[one] !== undefined,
  );
  if (what.length !== 1) throw new Error("A step does exactly one thing");
  if (step.tap !== undefined) {
    const [x, y] = typeof step.tap === "string" ? middleOf(step.tap, seen!.boxes) : (step.tap as [number, number]);
    await drag(await hand(), room!, [x, y, x, y], step.hold ?? 0.05);
  } else if (step.swipe)
    await drag(await hand(), room!, step.swipe as [number, number, number, number], step.seconds ?? SWIPE_S);
  else if (step.pinch) await pinch(await hand(), room!, step.pinch as [number, number], step.scale ?? 2);
  else if (step.type !== undefined) await (await hand()).typing.write(step.type);
  else if (step.key) await (await hand()).typing.press(control.press(NAMED[step.key]));
  else if (step.press === "notifications") (await hand()).say(control.notifications);
  else if (step.press === "appearance") await changeAppearance(serial);
  else if (step.press) await (await hand()).typing.press(control.press(PRESSED[step.press]));
  else if (step.turn) {
    const to = ((await rotationOf(serial)) + (step.turn === "right" ? 3 : 1)) % 4;
    if (!(await turnTo(serial, to as Rotation))) throw new Error("What is open does not turn");
  } else if (step.open !== undefined) await open(serial, step.open);
  else if (step.wait !== undefined) await pause(step.wait * 1000, undefined, signal && { signal });
}

/** Where a place is on the screen, from 0 to 1, and how large that is in pixels. */
function placeOn({ size, pixels }: Room, x: number, y: number) {
  if (x < 0 || y < 0 || x > size.width || y > size.height)
    throw new Error(`[${x}, ${y}] is not on the screen, which is ${size.width} × ${size.height}`);
  return {
    at: { x: x / size.width, y: y / size.height },
    whole: { width: Math.round(size.width * pixels), height: Math.round(size.height * pixels) },
  };
}

/** One after the other, a frame apart, from 0 to 1. */
async function inFrames(seconds: number, draw: (part: number) => void): Promise<void> {
  const begun = performance.now();
  for (let part = 0; part < 1;) {
    await pause(FRAME_MS);
    part = Math.min(1, (performance.now() - begun) / (seconds * 1000));
    draw(part);
  }
}

/** Fingers that go in lines, each `[from x, from y, to x, to y]`. */
async function move(hand: Hand, room: Room, ways: [number, number, number, number][], seconds: number): Promise<void> {
  const say = (kind: "down" | "move" | "up", part: number) => {
    for (const [finger, [x, y, toX, toY]] of ways.entries()) {
      const { at, whole } = placeOn(room, x + (toX - x) * part, y + (toY - y) * part);
      hand.say(control.touch(kind, finger, at, whole));
    }
  };
  // Both ends are looked at before a finger is down.
  for (const [x, y, toX, toY] of ways)
    for (const [a, b] of [
      [x, y],
      [toX, toY],
    ] as const)
      placeOn(room, a, b);
  say("down", 0);
  if (ways.some(([x, y, toX, toY]) => x !== toX || y !== toY)) await inFrames(seconds, (part) => say("move", part));
  else await pause(seconds * 1000);
  say("up", 1);
}

const drag = (hand: Hand, room: Room, way: [number, number, number, number], seconds: number) =>
  move(hand, room, [way], seconds);

async function pinch(hand: Hand, room: Room, [x, y]: [number, number], scale: number): Promise<void> {
  const { width, height } = room.size;
  // As far apart as there is room for on both sides.
  const far = Math.min(REACH * Math.min(width, height), x, y, width - x, height - y);
  const [from, to] = (scale > 1 ? [far / scale, far] : [far, far * scale]).map((off) => off / Math.SQRT2) as [
    number,
    number,
  ];
  const ways: [number, number, number, number][] = [
    [x - from, y - from, x - to, y - to],
    [x + from, y + from, x + to, y + to],
  ];
  await move(hand, room, ways, PINCH_S);
}

export async function changeAppearance(serial: string): Promise<void> {
  const isDark = (await shell(serial, "cmd uimode night")).includes("yes");
  await shell(serial, `cmd uimode night ${isDark ? "no" : "yes"}`);
}

const APP = /^[\w.]+$/;
const INSTALL_MS = 180_000;
const FRONT_MS = 5000;

/** Starts an app, opens an address, or installs an app and starts it. */
async function open(serial: string, what: string): Promise<void> {
  // The notifications would stay in front of it.
  await shell(serial, "cmd statusbar collapse");
  if (/^[a-z][\w+.-]*:/i.test(what) && !/^[a-z]:[\\/]/i.test(what)) {
    // The device's shell reads it: in single quotes nothing in it means anything.
    const address = `'${what.replaceAll("'", String.raw`'\''`)}'`;
    return begin(serial, `-a android.intent.action.VIEW -d ${address}`);
  }
  if (!what.endsWith(".apk")) {
    if (!APP.test(what)) throw new Error(`“${what}” is no package, no address and no .apk`);
    return launch(serial, what);
  }
  // Each time it is installed an app gets a new folder, also in the same version.
  const packages = async () => new Set((await shell(serial, "pm list packages -f")).split("\n"));
  const before = await packages();
  await adb(serial, { timeout: INSTALL_MS }, "install", "-r", "-t", resolve(what));
  const news = [...(await packages())].filter((line) => !before.has(line));
  const app = /=([\w.]+)\s*$/.exec(news[0] ?? "")?.[1];
  if (news.length !== 1 || app === undefined) throw new Error("It is installed. Open it by its package");
  await launch(serial, app);
}

async function launch(serial: string, app: string): Promise<void> {
  const said = await shell(
    serial,
    `cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${app}`,
  );
  const activity = said.trim().split("\n").at(-1)!;
  if (!activity.includes("/")) throw new Error(`There is no app ${app} that can be opened`);
  await begin(serial, `-n '${activity}'`);
}

/** Until it is in front: what was there before is at rest too, and would be taken for it. */
async function begin(serial: string, what: string): Promise<void> {
  const said = await adb(serial, { timeout: FRONT_MS }, "shell", `am start -W ${what}`).catch((error) => {
    // It began, and takes long.
    if (error instanceof TimeoutError) return "";
    throw error;
  });
  // `am` ends well also when it does not work.
  const why = said.split("\n").find((line) => line.startsWith("Error"));
  if (why !== undefined) throw new Error(why);
}

/** In dp, so that a place in it is that place on the screen. */
async function pictureOf(serial: string, size?: Size): Promise<string> {
  const png = await runForBytes([sdk().adb, "-s", serial, "exec-out", "screencap", "-p"]);
  return smaller(png, size?.width ?? 480, size?.height).toString("base64");
}
