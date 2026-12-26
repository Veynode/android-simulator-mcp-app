import { expect, test } from "bun:test";

import type { Rotation } from "../messages";
import { backOf, rotationOf } from "./rotation";

/** What is drawn after each: whether the picture lies across, and the news of its turn by then. */
function drawn(from: Rotation, next: Rotation | undefined, steps: [isAcross: boolean, news: Rotation][]): Rotation[] {
  let last = from;
  return steps.map(([isAcross, news]) => (last = rotationOf(isAcross, [news, next, last])));
}

test("it turns once and the right way, whether the picture or its news comes first", () => {
  // Upright from the right.
  for (const between of [[true, 0] as const, [false, 3] as const])
    expect(new Set([3, ...drawn(3, 0, [[...between], [false, 0]])])).toEqual(new Set([3, 0]));
  // To the right from upright.
  for (const between of [[false, 3] as const, [true, 0] as const])
    expect(new Set([0, ...drawn(0, 3, [[...between], [true, 3]])])).toEqual(new Set([0, 3]));
  // Nobody asked for it here.
  expect(
    drawn(3, undefined, [
      [true, 0],
      [false, 0],
    ]),
  ).toEqual([3, 0]);
});

test("begins as it stood before", () => {
  expect([backOf(0, 3), backOf(3, 0), backOf(0, 1), backOf(1, 0), backOf(1, 3), backOf(2, 2)]).toEqual([
    -90, 90, 90, -90, 0, 0,
  ]);
});
