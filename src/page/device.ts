import { type FromPage, KEY, type Rotation, type Screen } from "../messages";

const one = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const main = one("main");
const room = one("#room");
const device = one("#device");
const body = one("#body");
const screen = one("#screen");

/** So much is left free around the device. */
const MARGIN = 12;
/** The sizes that the magnifying glasses go through: 1 is as many px as the device has dp. */
const STEPS = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3];
/** The usual longer side, for one that does not say how large it is. */
const USUAL = 890;

/** All in dp. A tablet has a wider edge, and rounder corners would cover what is in them. */
const isTablet = ({ width, height }: Screen) => Math.min(width, height) >= 600;
const KEY_THICK = 3;
/** The keys of a Pixel, on the right: how far below its upper edge, and how long. */
const KEYS = [
  { name: "Power button", code: KEY.power, from: 0.21, length: 0.07 },
  { name: "Volume up", code: KEY.volumeUp, from: 0.32, length: 0.07 },
  { name: "Volume down", code: KEY.volumeDown, from: 0.392, length: 0.07 },
];

export type Zoom = "fit" | number;
type Size = { width: number; height: number };

/** The device on the page: its frame, its size and its turn. */
export class Device {
  readonly #send: (message: FromPage) => void;
  readonly #onZoom: (zoom: Zoom, scale: number) => void;
  #screen: Screen | undefined;
  #size: Size = { width: 1, height: 1 };
  scale = 1;
  zoom: Zoom = "fit";
  /** Without its frame there is only the screen. */
  framed = true;

  constructor(send: (message: FromPage) => void, onZoom: (zoom: Zoom, scale: number) => void) {
    this.#send = send;
    this.#onZoom = onZoom;
    new ResizeObserver(() => this.#fit()).observe(main);
  }

  get rotation(): Rotation {
    return this.#screen?.rotation ?? 0;
  }

  /** `pixels`: of the picture, which Android has turned already. */
  show(known: Screen | undefined, pixels: Size): void {
    const usual = USUAL / Math.max(pixels.width, pixels.height);
    const upright = known ?? { width: pixels.width * usual, height: pixels.height * usual, rotation: 0 as Rotation };
    this.#screen = upright;
    // The picture may be there before the news of its turn.
    const isAcross = pixels.width > pixels.height !== upright.width > upright.height;
    const seen = isAcross ? { width: upright.height, height: upright.width } : upright;
    const rotation = isAcross === (upright.rotation % 2 === 1) ? upright.rotation : isAcross ? 1 : 0;
    const edge = this.framed ? (isTablet(upright) ? 20 : 11) + KEY_THICK : 0;
    this.#size = { width: seen.width + 2 * edge, height: seen.height + 2 * edge };
    place(screen, { x: edge, y: edge, ...seen });
    const corner = isTablet(upright) ? 14 : 30;
    screen.style.borderRadius = `${corner}px`;
    device.style.width = `${this.#size.width}px`;
    device.style.height = `${this.#size.height}px`;
    body.hidden = !this.framed;
    Object.assign(body.style, { inset: `${KEY_THICK}px`, borderRadius: `${corner + edge - KEY_THICK}px` });
    for (const old of device.querySelectorAll(".key")) old.remove();
    if (this.framed) body.before(...KEYS.map((key) => this.#key(key, rotation)));
    this.#fit();
  }

  set(zoom: Zoom | "in" | "out"): void {
    if (zoom === "in") this.zoom = STEPS.find((step) => step > this.scale + 0.01) ?? STEPS.at(-1)!;
    else if (zoom === "out") this.zoom = STEPS.findLast((step) => step < this.scale - 0.01) ?? STEPS[0]!;
    else this.zoom = zoom;
    this.#fit();
  }

  frame(framed: boolean, pixels: Size): void {
    this.framed = framed;
    this.show(this.#screen, pixels);
  }

  #fit(): void {
    const { width, height } = this.#size;
    const { clientWidth, clientHeight } = main;
    const largest = Math.min((clientWidth - 2 * MARGIN) / width, (clientHeight - 2 * MARGIN) / height);
    this.scale = this.zoom === "fit" ? Math.max(0.1, largest) : this.zoom;
    device.style.scale = String(this.scale);
    room.style.width = `${width * this.scale + 2 * MARGIN}px`;
    room.style.height = `${height * this.scale + 2 * MARGIN}px`;
    this.#onZoom(this.zoom, this.scale);
  }

  #key({ name, code, from, length }: (typeof KEYS)[number], rotation: Rotation): HTMLButtonElement {
    const key = document.createElement("button");
    key.type = "button";
    key.className = "key";
    key.title = name;
    key.ariaLabel = name;
    // Turned to the left, the right side is above, and what was above is on the left.
    const side = (["right", "top", "left", "bottom"] as const)[rotation];
    const start = rotation < 2 ? from : 1 - from - length;
    const [along, long] = rotation % 2 === 0 ? ["top", "height"] : ["left", "width"];
    key.dataset.side = side;
    Object.assign(key.style, { [side]: "0", [along!]: `${start * 100}%`, [long!]: `${length * 100}%` });
    // It is held for as long as the pointer is.
    let isDown = false;
    const hold = (down: boolean) => {
      if (isDown === down) return;
      isDown = down;
      this.#send({ key: down ? "down" : "up", code });
    };
    key.addEventListener("pointerdown", ({ button, pointerId }) => {
      if (button !== 0) return;
      key.setPointerCapture(pointerId);
      hold(true);
    });
    key.addEventListener("pointerup", () => hold(false));
    key.addEventListener("pointercancel", () => hold(false));
    // From the keyboard, where no pointer was.
    key.addEventListener("click", ({ detail }) => {
      if (detail !== 0) return;
      hold(true);
      hold(false);
    });
    return key;
  }
}

function place({ style }: HTMLElement, { x, y, width, height }: Size & { x: number; y: number }) {
  Object.assign(style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
}
