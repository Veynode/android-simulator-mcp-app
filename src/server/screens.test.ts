import { afterEach, expect, test } from "bun:test";

import type { FromPage } from "../messages";
import type { Packet } from "./packets";
import { Screens } from "./screens";

const PICTURES = 20;
const SHOWN = { id: "device:none", name: "Phone", isReal: true, serial: "none" };

const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});

/** Stands in for scrcpy: so many pictures at once, and it keeps what it is told. */
function setup() {
  const told: number[][] = [];
  let heard = () => {};
  let hasEnded = false;
  const ended = Promise.withResolvers<void>();
  async function* packets(): AsyncGenerator<Packet> {
    yield { size: { width: 100, height: 200 } };
    yield { config: Uint8Array.of(0, 0, 1, 0x67, 0x42, 0xc0, 0x32) };
    for (let i = 0; i < PICTURES; i++) yield { picture: Uint8Array.of(i), isKey: i === 0 };
    await ended.promise;
  }
  const screens = new Screens(
    () =>
      Promise.resolve({
        packets,
        say: (message) => {
          told.push([...message]);
          heard();
        },
        text: () => Promise.resolve(""),
        close: () => {
          hasEnded = true;
          ended.resolve();
          heard();
        },
      }),
    () => ({ leavesLetters: () => Promise.resolve(true), untilRead: () => Promise.resolve() }),
  );
  closing.push(() => screens.close());
  return {
    screens,
    told,
    until: (isSo: () => boolean) =>
      new Promise<void>((resolve) => {
        heard = () => isSo() && resolve();
        heard();
      }),
    hasEnded: () => hasEnded,
  };
}

function open(address: string) {
  const socket = new WebSocket(address);
  socket.binaryType = "arraybuffer";
  const units: number[][] = [];
  let changed = () => {};
  socket.addEventListener("message", ({ data }) => {
    if (typeof data === "string") return;
    units.push([...new Uint8Array(data as ArrayBuffer)]);
    changed();
  });
  return {
    socket,
    units,
    say: (message: FromPage) => socket.send(JSON.stringify(message)),
    unitsAre: (count: number) =>
      new Promise<void>((resolve) => {
        changed = () => units.length >= count && resolve();
        changed();
      }),
  };
}

test("only a page with a ticket gets a screen, and once", async () => {
  const { screens } = setup();
  const address = (await screens.ticket(SHOWN)).address;
  await open(address).unitsAre(1);
  const again = open(address);
  await new Promise((resolve) => again.socket.addEventListener("close", resolve));
  expect(again.units).toEqual([]);
});

test("the first picture has with it what the decoder needs, and no more are sent than the page keeps up with", async () => {
  const { screens } = setup();
  const page = open((await screens.ticket(SHOWN)).address);
  await page.unitsAre(9);
  expect(page.units[0]).toEqual([1, 0x42, 0xc0, 0x32]);
  expect(page.units[1]).toEqual([2, 0, 0, 1, 0x67, 0x42, 0xc0, 0x32, 0]);
  expect(page.units[2]).toEqual([3, 1]);
  // Any that is too many would come before the answer to this.
  await new Promise<void>((resolve) => {
    page.socket.addEventListener("pong" as never, () => resolve());
    (page.socket as WebSocket & { ping: () => void }).ping();
  });
  expect(page.units.length).toBe(9);
  page.say({ seen: 8 });
  await page.unitsAre(17);
});

test("lifts the finger and the key of a page that goes away", async () => {
  const { screens, told, until, hasEnded } = setup();
  const page = open((await screens.ticket(SHOWN)).address);
  await page.unitsAre(3);
  page.say({ touch: "down", finger: 0, x: 0.5, y: 0.5 });
  page.say({ key: "down", code: 26 });
  await until(() => told.length === 2);
  page.socket.close();
  await until(hasEnded);
  expect(told.slice(2).map(([type, action]) => [type, action])).toEqual([
    [2, 1],
    [0, 1],
  ]);
});

test("a page that cannot connect here gets the same by way of its host", async () => {
  const { screens, told, until, hasEnded } = setup();
  const { ticket } = await screens.ticket(SHOWN);
  const units: number[] = [];
  for (let told = 0; units.length < 17;) {
    const seen = units.length - told;
    told = units.length;
    for (const unit of (await screens.hear(ticket, seen)).units) units.push(Buffer.from(unit, "base64")[0]!);
  }
  expect(units.slice(0, 9)).toEqual([1, 2, 3, 3, 3, 3, 3, 3, 3]);
  // Letters that no key writes are pasted, and what comes after them waits for that.
  const finger = { finger: 0, x: 0.5, y: 0.5 };
  const said: FromPage[] = [
    { touch: "down", ...finger },
    { text: "\u4f60" },
    { text: "\n" },
    { touch: "move", ...finger },
  ];
  await screens.say({ ticket, number: 1, said: said.map((one) => ({ at: 0, said: one })) });
  await until(() => told.length === 5);
  expect(told.map(([type]) => type)).toEqual([2, 9, 0, 0, 2]);
  screens.leave(ticket);
  await until(hasEnded);
  expect(told.at(-1)!.slice(0, 2)).toEqual([2, 1]);
  expect(() => screens.hear(ticket, 0)).toThrow("has left");
});

test("a page that is somewhere else gets pictures of the size it needs, and larger ones once it needs those", async () => {
  const sizes: (number | undefined)[] = [];
  const closed: number[] = [];
  const start = (_serial: string, _signal: AbortSignal, longest?: number) => {
    const nth = sizes.push(longest);
    const ended = Promise.withResolvers<void>();
    async function* packets(): AsyncGenerator<Packet> {
      yield { picture: Uint8Array.of(nth), isKey: true };
      await ended.promise;
    }
    const close = () => {
      closed.push(nth);
      ended.resolve();
    };
    return Promise.resolve({ packets, close, say: () => {}, text: () => Promise.resolve("") });
  };
  const screens = new Screens(start);
  closing.push(() => screens.close());
  const { ticket } = await screens.ticket({ ...SHOWN, longest: 960 });
  const pictures: number[] = [];
  const take = async (count: number) => {
    while (pictures.length < count)
      for (const unit of (await screens.hear(ticket, 0)).units) pictures.push(Buffer.from(unit, "base64").at(-1)!);
  };
  await take(1);
  const say = (number: number, longest: number) =>
    screens.say({ ticket, number, said: [{ at: 0, said: { longest } }] });
  // It is as large already.
  await say(1, 800);
  await say(2, 4000);
  await take(2);
  expect(pictures).toEqual([1, 2]);
  expect(sizes).toEqual([960, 1600]);
  expect(closed).toEqual([1]);
});
