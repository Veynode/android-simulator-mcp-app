/** What scrcpy's server is told, each as its `ControlMessageReader` reads it. */

const DOWN = 0;
const UP = 1;
const MOVE = 2;
const ACTION = { down: DOWN, up: UP, move: MOVE };
/** So far one message scrolls at most, and what one of Android's lines of a wheel is, in dp. */
const MOST_LINES = 16;
const LINE_DP = 64;
const MOST_BYTES = 1 << 18;

type Size = { width: number; height: number };
type Point = { x: number; y: number };

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/** Where it is on a picture of this size. One for a picture of another size is left out by the server. */
function place(message: Buffer, at: number, { x, y }: Point, { width, height }: Size): void {
  message.writeInt32BE(clamp(Math.round(x * width), 0, width - 1), at);
  message.writeInt32BE(clamp(Math.round(y * height), 0, height - 1), at + 4);
  message.writeUInt16BE(width, at + 8);
  message.writeUInt16BE(height, at + 10);
}

export function touch(kind: keyof typeof ACTION, finger: number, point: Point, size: Size): Buffer {
  const message = Buffer.alloc(32);
  message[0] = 2;
  message[1] = ACTION[kind];
  message.writeBigInt64BE(BigInt(finger), 2);
  place(message, 10, point, size);
  message.writeUInt16BE(kind === "up" ? 0 : 0xffff, 22);
  return message;
}

export function scroll(point: Point, across: number, down: number, size: Size): Buffer {
  const message = Buffer.alloc(21);
  message[0] = 3;
  place(message, 1, point, size);
  const lines = (dp: number) => Math.round(clamp(dp / LINE_DP / MOST_LINES, -1, 1) * 0x7fff);
  message.writeInt16BE(lines(across), 13);
  message.writeInt16BE(lines(down), 15);
  return message;
}

export function key(kind: "down" | "up", code: number, held = 0): Buffer {
  const message = Buffer.alloc(14);
  message[1] = ACTION[kind];
  message.writeInt32BE(code, 2);
  message.writeInt32BE(held, 10);
  return message;
}

function withText(head: number[], text: string): Buffer {
  const words = Buffer.from(text);
  const message = Buffer.alloc(head.length + 4 + words.length);
  message.set(head);
  message.writeUInt32BE(words.length, head.length);
  message.set(words, head.length + 4);
  return message;
}

const text = (words: string): Buffer => withText([1], words);

/** Whether Android's keyboards have all of its letters. All others go through the device's clipboard. */
export const hasKeys = (words: string) => /^[\x20-\x7e\n\b]*$/.test(words);

/** The server takes 300 bytes at once. */
export const letters = (words: string): Buffer[] => (words.match(/.{1,300}/g) ?? []).map(text);

export const press = (code: number): Buffer[] => [key("down", code), key("up", code)];

/** Puts it into the device's clipboard, and pastes it. The server reads no message that is longer. */
export function paste(words: string): Buffer {
  const message = withText([9, 0, 0, 0, 0, 0, 0, 0, 0, 1], words);
  if (message.length > MOST_BYTES) throw new Error("The text is too long to paste");
  return message;
}

export const notifications = Buffer.from([5]);

/** The device's own screen. While it is off the device is still awake, and the video goes on. */
export const ownScreen = (isOn: boolean): Buffer => Buffer.from([10, isOn ? 1 : 0]);

/** Copies what is chosen on the device. It answers with the text. */
export const copy = Buffer.from([8, 1]);
