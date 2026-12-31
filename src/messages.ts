/** What the page and its server say to each other. */

/** `id` is the same whether it runs or not. `isReal`: no emulator, but a phone or a tablet that is connected. */
export type Device = { id: string; name: string; system: string; running: boolean; isReal: boolean };
/** What the tool `simulator` answers, those that run first. `shown`: the one that the agent or the page used last. */
export type Devices = { devices: Device[]; shown?: string | undefined; missing?: Missing | undefined };
/** What this computer has not, without which nothing can be shown. `ask`: what the person can have the agent do. */
export type Missing = { what: string; ask?: string | undefined };
/** What the tool `open` answers. `watch`: only when the one that is shown runs. `isStarting`: it is on its way. */
export type Opened = Devices & { watch?: Watch | undefined; isStarting?: boolean | undefined };
/**
 * What the tools `open` and `watch` answer: where the screen comes from. The ticket is good for one page, and only for a short
 * time: at the address, or else for the tools `hear` and `say`.
 */
export type Watch = { address: string; ticket: string };
/**
 * What the tool `hear` answers: all that has come since the last answer, with the units of the screen in base64. One
 * answer may overtake another, so they are numbered from 1.
 */
export type Heard = { number: number; news: ToPage[]; units: string[]; ended?: string };
/** So many questions `hear` are open at once: with one, a picture would wait until the last answer has gone both ways. */
export const QUESTIONS = 3;
/** What the tool `say` takes, numbered in the same way. `at`: when it was done, in ms. `drawing`: a picture in base64. */
export type Said = { ticket: string; number: number; said: { at: number; said: FromPage }[]; drawing?: string };

/** What the tool `start` answers. While it is not ready the page asks again. */
export type Started = { isReady: boolean };

/** Quarters that the device is turned to the left, as Android counts them. */
export type Rotation = 0 | 1 | 2 | 3;
/** `width` and `height`: of the screen when it is not turned, in Android's points (dp). */
export type Screen = { width: number; height: number; rotation: Rotation };
export type Box = { x: number; y: number; width: number; height: number };
/**
 * Something on the screen as accessibility has it. Its box is from 0 to 1, of the picture. `depth`: how many of the
 * others it is in. `states`: what is true of it, such as `disabled`.
 */
export type Element = Box & {
  kind: string;
  label: string;
  id?: string;
  value?: string;
  depth: number;
  states: string[];
};

export type Deed =
  | "notifications"
  | "appearance"
  | "copy"
  | "paste"
  | "screenshot"
  | "record"
  | "stop-recording"
  | "elements"
  | "sound"
  | "no-sound"
  | "microphone"
  | "no-microphone"
  | "screen-off"
  | "screen-on"
  | "shut-down";

/** `x` and `y`: from 0 to 1, of the picture. Android turns it itself, so it is always as it is seen. */
export type Touch = { touch: "down" | "move" | "up"; finger: number; x: number; y: number };
/** In a binary message the page sends a PNG: the screen with what the person drew on it. */
export type FromPage =
  | Touch
  /** `across` and `down`: how far what is under the pointer goes, in dp. */
  | { scroll: { x: number; y: number; across: number; down: number } }
  /** A key by its number in Android (`KEYCODE_…`), with those that are held (`META_…`). */
  | { key: "down" | "up"; code: number; held?: number | undefined }
  /** `\b` takes the last letter away. */
  | { text: string }
  | { turn: Rotation }
  | { do: Deed }
  /** Puts what was captured, and is there, where the person finds it. */
  | { keep: string }
  /** Into the device's microphone, once that is on: 16 kHz, one channel, 16 bit, in base64. */
  | { speak: string }
  /** The page is done with so many pictures more. The server sends only a few ahead of that. */
  | { seen: number }
  /** The longer side of the screen has so many pixels where the page is. One that is somewhere else gets no more. */
  | { longest: number };

export type ToPage =
  /** Null: it does not say. */
  | { screen: Screen | null }
  | { recording: boolean }
  /** What the device plays comes here, and what the person says goes there. */
  | { sound: boolean }
  | { microphone: boolean }
  /** A drawing, or what the person asked for and has not kept yet. */
  | { captured: "screenshot" | "recording" | "drawing"; path: string }
  /** It is where the person finds it. */
  | { kept: string }
  | { elements: Element[]; app: string }
  | { failed: string };

/**
 * The screen comes in binary messages: one byte for the kind, then the data. `description`: the three bytes that name
 * the video's profile and level. `still`: a PNG. `sound`: a piece of Opus, 48 kHz with two channels.
 */
export const UNIT = { description: 1, key: 2, delta: 3, still: 4, sound: 5 } as const;

/** Those of Android's keys that both sides need. */
export const KEY = { home: 3, back: 4, volumeUp: 24, volumeDown: 25, power: 26, recents: 187 } as const;

/**
 * Where the server listens: the first that is free, for there is one server for each program that uses it. The page may
 * connect to these only, and a host may keep a page for longer than its server runs, so they are always the same.
 */
export const PORTS = [47620, 47621, 47622, 47623, 47624, 47625, 47626, 47627];
