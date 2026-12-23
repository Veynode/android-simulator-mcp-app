import type { FromPage } from "../messages";

const SHIFT = 0x41;
const ALT = 0x12;
const CONTROL = 0x3000;
/** Letters begin there in Android's numbers. */
const A = 29;

/** Keys that write nothing, by a browser's names and Android's numbers. */
const CODES: Record<string, number> = {
  Enter: 66,
  Backspace: 67,
  Delete: 112,
  Tab: 61,
  Escape: 111,
  ArrowUp: 19,
  ArrowDown: 20,
  ArrowLeft: 21,
  ArrowRight: 22,
  PageUp: 92,
  PageDown: 93,
  Home: 122,
  End: 123,
};
/** What an app does with ⌃, and a person on a Mac asks for with ⌘. */
const SHORTCUTS = "abfuixyz";

/** Other keys have names, such as Shift. A letter may take two of JavaScript's. */
const isLetter = (key: string) => key.length === 1 || (key.length === 2 && key.codePointAt(0)! > 0xffff);

type Pressed = Pick<KeyboardEvent, "key" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey" | "type">;

/** What the device is told of a key. Undefined: nothing, it stays the browser's. */
export function messageOf(event: Pressed): FromPage | undefined {
  const { key } = event;
  const kind = event.type === "keydown" ? "down" : "up";
  const held = (event.shiftKey ? SHIFT : 0) | (event.altKey ? ALT : 0);
  const code = Object.hasOwn(CODES, key) ? CODES[key] : undefined;
  if (event.ctrlKey || event.metaKey) {
    const letter = key.toLowerCase();
    // Through this computer's clipboard.
    if (letter === "c" || letter === "v")
      return kind === "down" ? { do: letter === "c" ? "copy" : "paste" } : undefined;
    const pressed =
      code ?? (key.length === 1 && SHORTCUTS.includes(letter) ? A + letter.charCodeAt(0) - 97 : undefined);
    return pressed === undefined ? undefined : { key: kind, code: pressed, held: held | CONTROL };
  }
  if (code !== undefined) return { key: kind, code, ...(held && { held }) };
  // What a key writes is known here, whatever the keyboard is.
  return kind === "down" && isLetter(key) ? { text: key } : undefined;
}
