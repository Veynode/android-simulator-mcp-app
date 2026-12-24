import { expect, test } from "bun:test";

import { scaled } from "./picture";

test("each pixel of a smaller picture is the mean of those it covers", () => {
  const grey = (...values: number[]) => values.flatMap((value) => [value, value, value, 255]);
  const picture = Uint8Array.from([...grey(0, 100, 10), ...grey(50, 50, 30)]);
  expect([...scaled(picture, { width: 3, height: 2 }, { width: 1, height: 1 })]).toEqual(grey(40));
  expect([...scaled(picture, { width: 3, height: 2 }, { width: 2, height: 1 })]).toEqual(grey(25, 48));
  expect([...scaled(picture, { width: 3, height: 2 }, { width: 3, height: 2 })]).toEqual([...picture]);
});
