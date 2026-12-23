import { expect, test } from "bun:test";

import { letters, paste, scroll, touch } from "./control";

const SIZE = { width: 712, height: 1600 };

test("a touch is laid out as scrcpy reads it, and stays on the screen", () => {
  const down = touch("down", 1, { x: 0.5, y: 1.2 }, SIZE);
  expect(down.length).toBe(32);
  expect([...down.subarray(0, 2)]).toEqual([2, 0]);
  expect(down.readBigInt64BE(2)).toBe(1n);
  expect([down.readInt32BE(10), down.readInt32BE(14), down.readUInt16BE(18), down.readUInt16BE(20)]).toEqual([
    356, 1599, 712, 1600,
  ]);
  expect(down.readUInt16BE(22)).toBe(0xffff);
  expect(touch("up", 1, { x: 0, y: 0 }, SIZE).readUInt16BE(22)).toBe(0);
});

test("a scroll goes as many dp as it is to, and no message further than it can", () => {
  // One line is 64 dp, and the number a sixteenth of the lines.
  const lines = (dp: number) => (scroll({ x: 0, y: 0 }, 0, dp, SIZE).readInt16BE(15) / 0x7fff) * 16;
  expect(lines(-128)).toBeCloseTo(-2, 2);
  expect(lines(5000)).toBe(16);
});

test("a text goes as keys where there are some, in parts, and else through the clipboard", () => {
  expect(letters("a".repeat(301)).map((message) => message.length)).toEqual([305, 6]);
  expect(paste("你").toString("utf8", 14)).toBe("你");
});
