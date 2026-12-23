import { fileURLToPath } from "node:url";

import type { Element } from "../messages";
import { adb, pixelsOf, shell } from "./devices";
import { run, TimeoutError } from "./run";
import { sdk } from "./sdk";

const TIMEOUT_MS = 8000;
/** What is less high or wide is at the edge of a list, and mostly out of sight. In pixels. */
const LEAST = 8;

/** `size`: of the screen as it is seen, in pixels. */
export type Found = { elements: Element[]; app: string; size: { width: number; height: number } };

const READER = fileURLToPath(new URL("../../device/look.jar", import.meta.url));

/** What is on the screen now, or soon: when it is at rest, but it does not wait for that for long. */
export async function elementsOf(serial: string): Promise<Found> {
  const [screen, keyboard, said] = await Promise.all([
    pixelsOf(serial),
    keyboardOf(serial),
    dump(serial).catch((error) => {
      // It hangs now and then, and works the next time.
      if (error instanceof TimeoutError) return dump(serial);
      throw error;
    }),
  ]);
  if (!said.includes("<hierarchy")) {
    const isAwake = (await shell(serial, "dumpsys power")).includes("mWakefulness=Awake");
    throw new Error(isAwake ? "What is on the screen cannot be read" : "The screen is off: press the power key");
  }
  return uncovered(elementsIn(said, screen), keyboard);
}

/** With a program of our own: see device/Look.java. */
async function dump(serial: string): Promise<string> {
  const file = `/data/local/tmp/android-simulator-${crypto.randomUUID()}.jar`;
  const { width, height, rotation } = await pixelsOf(serial);
  const [wide, high] = rotation % 2 === 1 ? [height, width] : [width, height];
  await adb(serial, "push", READER, file);
  const read = `CLASSPATH=/system/framework/uiautomator.jar:${file} app_process / Look ${rotation} ${wide} ${high}`;
  return run([sdk().adb, "-s", serial, "exec-out", `${read}; rm -f ${file}`], TIMEOUT_MS);
}

/** Where the on-screen keyboard is now. */
const keyboardOf = async (serial: string): Promise<Edges | undefined> =>
  keyboardIn(await shell(serial, "dumpsys window InputMethod").catch(() => ""));

type Edges = { left: number; top: number; right: number; bottom: number };

/** In pixels, from what the window manager says of it. */
export function keyboardIn(said: string): Edges | undefined {
  if (!/\bisVisible=true/.test(said)) return undefined;
  const region = /touchable region=SkRegion\((.*)\)/.exec(said)?.[1] ?? "";
  const parts = [...region.matchAll(/\((\d+),(\d+),(\d+),(\d+)\)/g)].map(([, ...edges]) => edges.map(Number));
  if (parts.length === 0) return undefined;
  const edge = (i: number, most: (...all: number[]) => number) => most(...parts.map((part) => part[i]!));
  return { left: edge(0, Math.min), top: edge(1, Math.min), right: edge(2, Math.max), bottom: edge(3, Math.max) };
}

/** Accessibility does not know that the keyboard lies over what is open: a tap there would write a letter. */
export function uncovered(found: Found, keyboard: Edges | undefined): Found {
  if (!keyboard) return found;
  const { width, height } = found.size;
  const box = {
    x: keyboard.left / width,
    y: keyboard.top / height,
    width: (keyboard.right - keyboard.left) / width,
    height: (keyboard.bottom - keyboard.top) / height,
  };
  const isUnder = (one: Element) => {
    const [x, y] = [one.x + one.width / 2, one.y + one.height / 2];
    return x > box.x && y > box.y && x < box.x + box.width && y < box.y + box.height;
  };
  const elements = found.elements.filter((one) => !isUnder(one));
  return { ...found, elements: [...elements, { kind: "Keyboard", label: "", depth: 0, states: [], ...box }] };
}

type Node = { element: Element; around: Node[]; isUseful: boolean; isUsed: boolean };

/** What is told of a thing, by the name that the reader has for it. */
const STATES = { selected: "selected", focused: "focused", scrollable: "scrollable", password: "password" };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (text: string) =>
  text.replaceAll(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, decimal, hex, name) => {
    if (name) return ENTITIES[name] ?? whole;
    const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd";
  });

/** Android puts what has a quotation mark in it into single ones. */
const NODE = /<\/node>|<node\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
const ATTRIBUTE = /([\w-]+)=(?:"([^"]*)"|'([^']*)')/g;

/** `size`: of the screen when it is not turned, in the pixels that the boxes count in. */
export function elementsIn(xml: string, size: { width: number; height: number }): Found {
  const isAcross = Number(/<hierarchy[^>]*rotation="(\d)"/.exec(xml)?.[1] ?? 0) % 2 === 1;
  const [wide, high] = isAcross ? [size.height, size.width] : [size.width, size.height];
  const nodes: Node[] = [];
  /** Those around the one that is read. */
  const around: Node[] = [];
  let app = "";
  for (const [tag, attributes, closed] of xml.matchAll(NODE)) {
    if (tag === "</node>") {
      around.pop();
      continue;
    }
    const has = Object.fromEntries(
      [...attributes!.matchAll(ATTRIBUTE)].map(([, name, inTwo, inOne]) => [name!, plain((inTwo ?? inOne)!)]),
    );
    const [left, top, right, bottom] = [...(has.bounds ?? "").matchAll(/-?\d+/g)].map(Number);
    const kind = (has.class ?? "").split(".").at(-1) || "View";
    // What stands in a field is no name for it.
    const isField = kind.endsWith("EditText");
    const words = (isField ? "" : has.text) || has["content-desc"] || (isField && has.hint) || "";
    const element: Element = {
      kind,
      label: words,
      depth: 0,
      states: [
        ...(has.enabled === "false" ? ["disabled"] : []),
        ...Object.entries(STATES).flatMap(([name, state]) => (has[name] === "true" ? [state] : [])),
      ],
      ...(has["resource-id"] && { id: has["resource-id"] }),
      ...(isField && has.text && has.text !== has.hint && { value: has.text }),
      ...(has.checkable === "true" && { value: has.checked === "true" ? "on" : "off" }),
      x: (left ?? 0) / wide,
      y: (top ?? 0) / high,
      width: ((right ?? 0) - (left ?? 0)) / wide,
      height: ((bottom ?? 0) - (top ?? 0)) / high,
    };
    // What only holds others is none that a person means.
    const isUsed = has.clickable === "true" || has.checkable === "true" || has["long-clickable"] === "true";
    const isUseful = words !== "" || isUsed || has.scrollable === "true";
    const node: Node = { element, around: [...around], isUseful, isUsed };
    // The app's own come after those of the system's bars, which are small.
    if (around.length === 0 && element.width * element.height > 0.5) app = has.package ?? app;
    nodes.push(node);
    // A row has no words of its own: it is called what stands in it first.
    let isName = false;
    if (words)
      for (const outer of around)
        if (outer.isUsed && outer.element.label === "") {
          outer.element.label = words;
          isName = true;
        }
    // It is the row then.
    if (isName && !isUsed && !isField) node.isUseful = false;
    if (!closed) around.push(node);
  }
  const elements = nodes.filter(
    ({ element, isUseful }) => isUseful && element.width * wide >= LEAST && element.height * high >= LEAST,
  );
  const told = new Set(elements);
  for (const { element, around: outer } of elements) element.depth = outer.filter((one) => told.has(one)).length;
  return { elements: elements.map(({ element }) => element), app, size: { width: wide, height: high } };
}
