import { z } from "zod";

import type { FromPage } from "../messages";

// A finger may leave the picture, and has to be lifted there too.
const part = z.number();
const whole = z.int32().min(0);
/** Of the pictures that a page wants, their longer side. */
export const LONGEST = z.int32().min(160).max(8192);

const FROM_PAGE: z.ZodType<FromPage> = z.union([
  z.strictObject({ touch: z.enum(["down", "move", "up"]), finger: whole, x: part, y: part }),
  z.strictObject({ scroll: z.strictObject({ x: part, y: part, across: z.number(), down: z.number() }) }),
  z.strictObject({ key: z.enum(["down", "up"]), code: whole, held: whole.optional() }),
  z.strictObject({ text: z.string().max(10_000) }),
  z.strictObject({ turn: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]) }),
  z.strictObject({
    do: z.enum([
      "notifications",
      "appearance",
      "copy",
      "paste",
      "screenshot",
      "record",
      "stop-recording",
      "elements",
      "sound",
      "no-sound",
      "microphone",
      "no-microphone",
      "screen-off",
      "screen-on",
      "shut-down",
    ]),
  }),
  z.strictObject({ keep: z.string().max(4096) }),
  z.strictObject({ speak: z.base64().max(20_000) }),
  z.strictObject({ seen: whole }),
  z.strictObject({ longest: LONGEST }),
]);

/** What a page says, or nothing if it is none of what it can say: some of it becomes a command on the device. */
export const fromPage = (said: unknown): FromPage | undefined => FROM_PAGE.safeParse(said).data;

/** As it comes on a connection of the page's own. */
export function fromText(message: string): FromPage | undefined {
  try {
    return fromPage(JSON.parse(message));
  } catch {
    return undefined;
  }
}
