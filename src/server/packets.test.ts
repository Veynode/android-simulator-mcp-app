import { expect, test } from "bun:test";

import { NothingError, Packets, profileOf, SOUND_INTRO } from "./packets";

const INTRO = [...new Uint8Array(64), ...Buffer.from("h264")];
const SIZE = [0x80, 0, 0, 0, 0, 0, 0x02, 0xc8, 0, 0, 0x06, 0x40];
const CONFIG = [0x40, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 7, 8];
const KEY = [0x20, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 3, 1, 2, 3];
const OTHER = [0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 1, 9];

test("finds the same packets, however they are cut", () => {
  const all = Uint8Array.from([...INTRO, ...SIZE, ...CONFIG, ...KEY, ...OTHER]);
  const expected = [
    { size: { width: 712, height: 1600 } },
    { config: [7, 8] },
    { picture: [1, 2, 3], isKey: true },
    { picture: [9], isKey: false },
  ];
  for (const step of [1, 7, 70, all.length]) {
    const packets = new Packets();
    const found = [];
    for (let at = 0; at < all.length; at += step) found.push(...packets.take(all.subarray(at, at + step)));
    const plain = found.map((packet) => {
      if ("config" in packet) return { config: [...packet.config] };
      return "picture" in packet ? { ...packet, picture: [...packet.picture] } : packet;
    });
    expect(plain).toEqual(expected);
  }
});

test("a device that gives no sound says so in place of the codec", () => {
  expect(new Packets(SOUND_INTRO).take(Uint8Array.from([...Buffer.from("opus"), ...OTHER]))).toHaveLength(1);
  for (const none of [0, 1])
    expect(() => new Packets(SOUND_INTRO).take(Uint8Array.of(0, 0, 0, none))).toThrow(NothingError);
});

test("finds the profile behind a head of three or four bytes", () => {
  expect([...profileOf(Uint8Array.of(0, 0, 0, 1, 0x67, 0x42, 0xc0, 0x32, 0xda))]).toEqual([0x42, 0xc0, 0x32]);
  expect([...profileOf(Uint8Array.of(0, 0, 1, 0x67, 0x64, 0, 0x28, 0xac))]).toEqual([0x64, 0, 0x28]);
});
