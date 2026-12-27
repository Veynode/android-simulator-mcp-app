import { useSyncExternalStore } from "react";

import type { Deed, Device, KEY } from "../messages";
import type { Zoom } from "./device";

/** In place of the device, or over its last picture. */
export type Words = {
  kind: "busy" | "off" | "missing" | "failed";
  title: string;
  text?: string | undefined;
  /** What the button that looks again says. */
  action?: string | undefined;
  /** What the person can have the agent do about it. */
  ask?: string | undefined;
};

/** `small`: a `data:` address of what is seen of it. `picture`: all of a screenshot, where the chat takes one. */
export type Captured = {
  kind: "screenshot" | "recording";
  path: string;
  of: string;
  small: string;
  picture?: Promise<Blob> | undefined;
};

/** What the rows around the device show. */
export type State = {
  theme: "light" | "dark";
  isInline: boolean;
  devices: Device[];
  /** The one that is shown, or is to be. */
  chosen: Device | undefined;
  isChoosing: boolean;
  isConnected: boolean;
  /** Its screen is seen, and can be used. */
  isSeen: boolean;
  /** What a press on the screen does. */
  mode: "use" | "pick" | "draw";
  /** What is on the screen is known, so that something of it can be chosen. */
  canPick: boolean;
  isTyping: boolean;
  recording: boolean;
  /** When it began, if that is known, in ms. */
  since: number | undefined;
  /** What the device plays is heard here. */
  hears: boolean;
  /** The host lets this page use the microphone. */
  canSpeak: boolean;
  /** The device hears the person. */
  speaks: boolean;
  zoom: Zoom;
  scale: number;
  framed: boolean;
  words: Words | undefined;
  /** For the person to say where it is to go. */
  captured: Captured | undefined;
};

export type Actions = {
  act: (deed: Deed) => void;
  press: (key: keyof typeof KEY) => void;
  /** With the control key held. */
  shortcut: (key: string) => void;
  choose: (device: Device) => void;
  /** Asks again which there are. */
  refresh: () => void;
  look: () => void;
  ask: (prompt: string) => void;
  rotate: (quarters: 1 | -1) => void;
  listen: () => void;
  speak: () => void;
  record: () => void;
  zoom: (zoom: Zoom | "in" | "out") => void;
  frame: () => void;
  type: () => void;
  mode: (mode: State["mode"]) => void;
  undo: () => void;
  clear: () => void;
  giveDrawing: () => void;
  give: () => void;
  keep: () => void;
  drop: () => void;
};

let state: State = {
  theme: "light",
  isInline: false,
  devices: [],
  chosen: undefined,
  isChoosing: false,
  isConnected: false,
  isSeen: false,
  mode: "use",
  canPick: false,
  isTyping: false,
  recording: false,
  since: undefined,
  hears: false,
  canSpeak: false,
  speaks: false,
  zoom: "fit",
  scale: 1,
  framed: true,
  words: undefined,
  captured: undefined,
};
const hearers = new Set<() => void>();

export const now = (): Readonly<State> => state;

export function set(change: Partial<State>): void {
  if (Object.entries(change).every(([name, value]) => state[name as keyof State] === value)) return;
  state = { ...state, ...change };
  for (const hear of hearers) hear();
}

const subscribe = (hear: () => void) => {
  hearers.add(hear);
  return () => void hearers.delete(hear);
};
export const useStore = () => useSyncExternalStore(subscribe, now);
