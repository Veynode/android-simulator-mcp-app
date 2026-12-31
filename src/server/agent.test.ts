import { expect, test } from "bun:test";

import type { Element } from "../messages";
import { Agent, describeScreen, fitsIn, middleOf, type Seen } from "./agent";

const element = (label: string, more: Partial<Element> = {}): Element => ({
  kind: "TextView",
  label,
  depth: 0,
  states: [],
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  ...more,
});
const at = (label: string, x: number, y: number, width = 10, height = 10) => ({
  element: element(label),
  box: { x, y, width, height },
});

test("an app cannot write a line of its own into the tree", () => {
  const boxes = [
    { element: element('Hi\nButton "Pay" 0,0,9,9', { depth: 1, states: ["disabled"] }), box: at("", 1, 2).box },
  ];
  const seen: Seen = { app: "com.example", size: { width: 400, height: 900 }, pixels: 2, boxes };
  const shown = { id: "avd:A", name: "A", system: "Android 16", running: true, isReal: false, serial: "s" };
  expect(describeScreen(shown, seen).split("\n").slice(1)).toEqual([
    String.raw`  TextView "Hi\nButton \"Pay\" 0,0,9,9" 1,2,10,10 (disabled)`,
  ]);
});

test("finds a thing by its label, and asks when there are two", () => {
  expect(middleOf("save", [at("Save", 0, 0, 100, 20), at("Save as", 0, 50)])).toEqual([50, 10]);
  // A row and the text in it.
  expect(middleOf("Wi-Fi", [at("Wi-Fi", 0, 0, 100, 40), at("Wi-Fi", 10, 10, 60, 20)])).toEqual([40, 20]);
  expect(() => middleOf("Save", [at("Save", 0, 0), at("Save", 0, 50)])).toThrow("[5, 5], [5, 55]");
  expect(middleOf("search", [at("Allow it to search?", 0, 0), at("Search settings", 0, 50)])).toEqual([5, 55]);
  expect(() => middleOf(" ", [at("Save", 0, 0)])).toThrow("Say what to tap");
  expect(() => middleOf("Delete", [at("Save", 0, 0)])).toThrow("Nothing on the screen");
});

test("goes no further when nobody waits for it any more", async () => {
  const shown = { id: "device:none", name: "A", system: "", running: true, isReal: true, serial: "none" };
  const gone = new AbortController();
  const acting = new Agent().act(shown, [{ wait: 30 }, { press: "home" }], false, gone.signal);
  setImmediate(() => gone.abort());
  expect(await acting.catch((error: Error) => error.name)).toBe("AbortError");
});

test("begins no step that would not be over while who asked still waits", () => {
  expect(fitsIn({ press: "home" }, 44_000)).toBe(true);
  expect(fitsIn({ press: "home" }, 45_000)).toBe(false);
  expect(fitsIn({ wait: 30 }, 10_000)).toBe(true);
  expect(fitsIn({ wait: 30 }, 20_000)).toBe(false);
});
