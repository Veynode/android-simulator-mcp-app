import { afterEach, expect, jest, test } from "bun:test";

import { Awake } from "./awake";

afterEach(() => void jest.useRealTimers());

/** `done`: what a device was told. `unplug`: the last connection to it ends by itself. */
function trial() {
  jest.useFakeTimers();
  const done: string[] = [];
  let unplug = () => {};
  const awake = new Awake(() => {
    done.push("keep");
    const { promise, resolve } = Promise.withResolvers<void>();
    unplug = resolve;
    return { end: () => done.push("end"), ended: promise };
  });
  return { awake, done, unplug: () => unplug() };
}

test("a device is kept awake once, until the last that needs it has gone for a while", () => {
  const { awake, done } = trial();
  const first = awake.hold("a");
  const second = awake.hold("a");
  first();
  first();
  jest.advanceTimersByTime(10_000);
  expect(done).toEqual(["keep"]);

  // It comes again at once.
  second();
  const third = awake.hold("a");
  jest.advanceTimersByTime(10_000);
  expect(done).toEqual(["keep"]);

  third();
  jest.advanceTimersByTime(10_000);
  expect(done).toEqual(["keep", "end"]);
});

test("one that was unplugged is kept awake anew when it is there again", async () => {
  const { awake, done, unplug } = trial();
  awake.hold("a");
  unplug();
  await Promise.resolve();
  awake.hold("a");
  expect(done).toEqual(["keep", "keep"]);
});
