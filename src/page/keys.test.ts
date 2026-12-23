import { expect, test } from "bun:test";

import { messageOf } from "./keys";

const press = (key: string, more: object = {}) =>
  messageOf({ key, type: "keydown", shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...more });

test("letters are written, other keys pressed, and the browser keeps the rest", () => {
  expect(press("É")).toEqual({ text: "É" });
  expect(press("é", { type: "keyup" })).toBeUndefined();
  expect(press("Enter")).toEqual({ key: "down", code: 66 });
  expect(press("ArrowLeft", { shiftKey: true })).toEqual({ key: "down", code: 21, held: 0x41 });
  expect(press("Shift")).toBeUndefined();
  expect(press("Dead")).toBeUndefined();
  expect(press("r", { metaKey: true })).toBeUndefined();
});

test("⌘ does what ⌃ does on Android, and copies through this computer", () => {
  expect(press("a", { metaKey: true })).toEqual({ key: "down", code: 29, held: 0x3000 });
  expect(press("Z", { metaKey: true, shiftKey: true })).toEqual({ key: "down", code: 54, held: 0x3041 });
  expect(press("c", { metaKey: true })).toEqual({ do: "copy" });
  expect(press("v", { ctrlKey: true, type: "keyup" })).toBeUndefined();
});
