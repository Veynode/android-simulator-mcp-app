import { encode } from "jpeg-js";
import { PNG } from "pngjs";

export type Size = { width: number; height: number };

const QUALITY = 80;

/** Makes a smaller JPEG of a PNG. Without a height it keeps its shape. */
export function smaller(png: Buffer, width: number, height?: number): Buffer {
  const whole = PNG.sync.read(png);
  const size = { width, height: height ?? Math.round((width * whole.height) / whole.width) };
  return encode({ ...size, data: scaled(whole.data, whole, size) }, QUALITY).data;
}

/** Each new pixel is the mean of those it covers. In red, green, blue and alpha, one byte for each. */
export function scaled(data: Uint8Array, from: Size, to: Size): Buffer {
  const made = Buffer.alloc(to.width * to.height * 4);
  for (let y = 0; y < to.height; y++) {
    const top = Math.floor((y * from.height) / to.height);
    const bottom = Math.max(top + 1, Math.floor(((y + 1) * from.height) / to.height));
    for (let x = 0; x < to.width; x++) {
      const left = Math.floor((x * from.width) / to.width);
      const right = Math.max(left + 1, Math.floor(((x + 1) * from.width) / to.width));
      const sum = [0, 0, 0, 0];
      for (let row = top; row < bottom; row++)
        for (let at = (row * from.width + left) * 4, end = at + (right - left) * 4; at < end; at++)
          sum[at % 4]! += data[at]!;
      const count = (bottom - top) * (right - left);
      for (let i = 0; i < 4; i++) made[(y * to.width + x) * 4 + i] = Math.round(sum[i]! / count);
    }
  }
  return made;
}
