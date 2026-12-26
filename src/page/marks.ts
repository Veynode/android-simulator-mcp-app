import type { Element } from "../messages";
import { quoted } from "../quoted";
import { placeOf } from "./input";

const COLOR = "#ff453a";
/** Of a line, to the shorter side of the screen. */
const THICK = 0.012;

type Point = { x: number; y: number };

/** The person draws on the screen. */
export class Drawing {
  readonly #canvas: HTMLCanvasElement;
  readonly #below: HTMLCanvasElement;
  #lines: Point[][] = [];

  constructor(canvas: HTMLCanvasElement, below: HTMLCanvasElement) {
    this.#canvas = canvas;
    this.#below = below;
    let line: Point[] | undefined;
    const add = (event: PointerEvent) => {
      line?.push(placeOf(canvas, event));
      this.#draw();
    };
    canvas.addEventListener("pointerdown", (event) => {
      if (line || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      line = [];
      this.#lines.push(line);
      add(event);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (line) add(event);
    });
    const end = () => (line = undefined);
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  get isEmpty(): boolean {
    return this.#lines.length === 0;
  }

  open(): void {
    const { width, height } = this.#below;
    Object.assign(this.#canvas, { width, height, hidden: false });
    this.clear();
  }

  close(): void {
    this.#canvas.hidden = true;
    this.#lines = [];
  }

  undo(): void {
    this.#lines.pop();
    this.#draw();
  }

  clear(): void {
    this.#lines = [];
    this.#draw();
  }

  /** The screen with the lines on it. */
  async picture(): Promise<Blob> {
    const { width, height } = this.#below;
    const whole = new OffscreenCanvas(width, height);
    const pen = whole.getContext("2d")!;
    for (const layer of [this.#below, this.#canvas]) pen.drawImage(layer, 0, 0);
    return whole.convertToBlob({ type: "image/png" });
  }

  #draw(): void {
    const { width, height } = this.#canvas;
    const pen = this.#canvas.getContext("2d")!;
    pen.clearRect(0, 0, width, height);
    Object.assign(pen, {
      strokeStyle: COLOR,
      lineWidth: Math.min(width, height) * THICK,
      lineCap: "round",
      lineJoin: "round",
    });
    for (const [first, ...others] of this.#lines) {
      if (!first) continue;
      pen.beginPath();
      pen.moveTo(first.x * width, first.y * height);
      // One that is only pressed is a dot. WebKit draws nothing for a line without a length.
      for (const { x, y } of others.length > 0 ? others : [{ ...first, x: first.x + 0.0001 }])
        pen.lineTo(x * width, y * height);
      pen.stroke();
    }
  }
}

/** So many pixels its longer side has. */
const SMALL = 160;

/** The screen as it is seen, small. */
export function drawSmall(small: HTMLCanvasElement, screen: HTMLCanvasElement): void {
  const scale = SMALL / Math.max(screen.width, screen.height);
  const [width, height] = [screen.width * scale, screen.height * scale];
  Object.assign(small, { width, height });
  small.getContext("2d")!.drawImage(screen, 0, 0, small.width, small.height);
}

/** The smallest of those at a place: the others are around it. */
export function elementAt(elements: Element[], { x, y }: Point): Element | undefined {
  const at = elements.filter((one) => x >= one.x && x <= one.x + one.width && y >= one.y && y <= one.y + one.height);
  return at.toSorted((a, b) => a.width * a.height - b.width * b.height)[0];
}

/** What the agent is told of one. */
export function describe({ kind, label, id, value }: Element): string {
  const more = [id && `resource-id ${quoted(id)}`, value && `value ${quoted(value)}`].filter(Boolean).join(", ");
  return `${kind}${label ? ` ${quoted(label)}` : ""}${more ? ` (${more})` : ""}`;
}
