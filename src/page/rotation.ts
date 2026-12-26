import type { Rotation } from "../messages";

/**
 * How a picture is turned. It says only whether it lies across, and the news of its turn may come before it or after:
 * so the first of these that goes with it, from what is known best to what was there before.
 */
export const rotationOf = (isAcross: boolean, known: (Rotation | undefined)[]): Rotation =>
  known.find((one) => one !== undefined && isAcross === (one % 2 === 1)) ?? (isAcross ? 1 : 0);

/** How far, in degrees, one that is turned now has to go back to stand as before. Half a turn is not shown. */
export function backOf(before: Rotation, now: Rotation): number {
  const quarters = (now - before + 4) % 4;
  return quarters === 1 ? 90 : quarters === 3 ? -90 : 0;
}
