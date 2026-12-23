import type { FromPage, Touch } from "../messages";
import { messageOf } from "./keys";

/** A line of a wheel that counts in those, in px. */
const LINE = 16;

/** Where on the screen an event is, from 0 to 1. */
export function placeOf(canvas: HTMLElement, { clientX, clientY }: MouseEvent): { x: number; y: number } {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  return { x: (clientX - left) / width, y: (clientY - top) / height };
}

/**
 * What is done on the canvas goes to the device: fingers, a wheel and the keys. While it is not `isUsed` nothing new
 * begins, but what is down is still lifted. `scale`: of the page to its dp.
 */
export function listen(
  canvas: HTMLCanvasElement,
  send: (message: FromPage) => void,
  isUsed: () => boolean,
  scale: () => number,
): void {
  /** The browser's pointers, by the numbers of their fingers. */
  const fingers = new Map<number, number>();
  /** The one that pinches: a second finger is across from it. */
  let pinching: number | undefined;
  const touch = (kind: Touch["touch"], event: PointerEvent) => {
    const finger = fingers.get(event.pointerId);
    if (finger === undefined) return;
    const { x, y } = placeOf(canvas, event);
    send({ touch: kind, finger, x, y });
    if (pinching === event.pointerId) send({ touch: kind, finger: finger + 1, x: 1 - x, y: 1 - y });
  };
  canvas.addEventListener("pointerdown", (event) => {
    if (!isUsed() || event.button !== 0 || pinching !== undefined) return;
    let free = 0;
    while ([...fingers.values()].includes(free)) free++;
    fingers.set(event.pointerId, free);
    if (event.altKey && free === 0) pinching = event.pointerId;
    canvas.setPointerCapture(event.pointerId);
    touch("down", event);
  });
  canvas.addEventListener("pointermove", (event) => touch("move", event));
  const lift = (event: PointerEvent) => {
    touch("up", event);
    fingers.delete(event.pointerId);
    if (pinching === event.pointerId) pinching = undefined;
  };
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  // As with any mouse on Android.
  canvas.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    if (!isUsed()) return;
    send({ key: "down", code: 4 });
    send({ key: "up", code: 4 });
  });

  canvas.addEventListener(
    "wheel",
    (event) => {
      // With this key a browser zooms.
      if (event.ctrlKey) return;
      event.preventDefault();
      if (!isUsed()) return;
      const dp = (event.deltaMode === event.DOM_DELTA_LINE ? LINE : 1) / scale();
      send({ scroll: { ...placeOf(canvas, event), across: -event.deltaX * dp, down: -event.deltaY * dp } });
    },
    { passive: false },
  );

  /** Keys that are down, by the browser's names. */
  const held = new Map<string, FromPage & { key: string }>();
  canvas.addEventListener("keydown", (event) => {
    const message = isUsed() ? messageOf(event) : undefined;
    if (!message) return;
    event.preventDefault();
    if ("key" in message) held.set(event.code, message);
    send(message);
  });
  const release = (code: string) => {
    const message = held.get(code);
    if (message && held.delete(code)) send({ ...message, key: "up" });
  };
  canvas.addEventListener("keyup", (event) => {
    release(event.code);
    // A Mac does not say when a key is let go while ⌘ is held.
    if (event.key === "Meta") for (const code of held.keys()) release(code);
  });
  canvas.addEventListener("blur", () => {
    for (const code of held.keys()) release(code);
  });
}
