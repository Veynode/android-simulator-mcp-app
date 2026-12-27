import { writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocket } from "ws";

import {
  type Deed,
  type FromPage,
  type Heard,
  PORTS,
  type Rotation,
  type Said,
  type ToPage,
  type Touch,
  UNIT,
  type Watch,
} from "../messages";
import { changeAppearance } from "./agent";
import { clipboard, setClipboard } from "./clipboard";
import * as control from "./control";
import { adb, devices, type Known, screenOf, shell, turnTo } from "./devices";
import { elementsOf } from "./elements";
import { type Door, openDoor } from "./door";
import { Far } from "./far";
import { keep, newFile } from "./files";
import { fromText } from "./from-page";
import { Latest } from "./latest";
import { Microphone } from "./microphone";
import { profileOf } from "./packets";
import { recordOn, type Recording } from "./recording";
import { runForBytes } from "./run";
import { LONGEST, Scrcpy, soundOf } from "./scrcpy";
import { sdk } from "./sdk";
import { onDevice, Typing } from "./typing";

/** So long a page has to connect. */
const TICKET_MS = 30_000;
/** So many pictures are on their way to a page on this computer at most. */
const AHEAD = 8;

const SHUT_DOWN = "The emulator was shut down";
const END_TRIES = 3;
const END_MS = 700;

/** `longest`: as a page says it later, when it needs larger pictures. */
export type Shown = Pick<Known, "id" | "name" | "isReal"> & { serial: string; longest?: number | undefined };
export type Watcher = {
  shown: Shown;
  gone: AbortController;
  scrcpy?: Awaited<ReturnType<Start>>;
  /** The longer side of its pictures, for a page that is somewhere else, and the one that takes its place with others. */
  longest?: number | undefined;
  larger?: Promise<Awaited<ReturnType<Start>> | undefined> | undefined;
  enlarge?: (longest: number) => void;
  /** The device's own screen is off, which lasts as long as its scrcpy. */
  isDark?: boolean;
  /** Of the video, which touches are counted in. */
  size: { width: number; height: number };
  /** Fingers that are down, and keys that are. */
  fingers: Map<number, Touch>;
  keys: Set<number>;
  /** That the person had let the device turn by itself, before it was turned here. */
  letTurn?: boolean;
  turning?: Latest<Rotation>;
  recording?: Recording | undefined;
  isBeginning?: boolean;
  /** Ends what is heard, and what is spoken into. */
  sound?: AbortController | undefined;
  microphone?: AbortController | undefined;
  speak?: ((sound: string) => void) | undefined;
  ahead: number;
  /** It waits for the page. */
  more?: (() => void) | undefined;
  typing: Typing;
};
type Start = (
  serial: string,
  signal: AbortSignal,
  longest?: number,
) => Promise<Pick<Scrcpy, "packets" | "say" | "text" | "close">>;
/** One that watches: on a connection of its own, or by way of its host. */
export type Page = {
  readonly data: Watcher;
  /** So many pictures are on their way to it at most. */
  readonly most: number;
  send: (news: string) => unknown;
  sendBinary: (unit: Uint8Array) => unknown;
  close: (code?: number, why?: string) => void;
};

const watcherOf = (shown: Shown, typesOn: typeof onDevice): Watcher => {
  const data: Watcher = {
    shown,
    gone: new AbortController(),
    size: { width: 1, height: 1 },
    fingers: new Map(),
    keys: new Set(),
    ahead: 0,
    typing: new Typing((message) => data.scrcpy?.say(message), typesOn(shown.serial)),
  };
  return data;
};

/**
 * Gives pages the screens of devices, and takes what they do there. One on this computer connects here itself, and
 * brings a ticket that it was given through its host: any other page in a browser could connect here too. One that is
 * somewhere else has its host carry everything.
 */
export class Screens {
  readonly #tickets = new Map<string, Shown>();
  readonly #pages = new Set<Page>();
  readonly #far = new Map<string, Far>();
  readonly #start: Start;
  readonly #typesOn: typeof onDevice;
  #door: Promise<Door> | undefined;
  onShutDown?: (id: string) => void;

  constructor(
    start: Start = (serial, signal, longest) => Scrcpy.start(serial, { signal, longest }),
    typesOn = onDevice,
  ) {
    this.#start = start;
    this.#typesOn = typesOn;
  }

  /** Where one page can watch this device. */
  async ticket(shown: Shown): Promise<Watch> {
    const { port } = await (this.#door ??= this.#open());
    const ticket = crypto.randomUUID() + crypto.randomUUID();
    this.#tickets.set(ticket, shown);
    setTimeout(() => this.#tickets.delete(ticket), TICKET_MS).unref();
    return { address: `ws://127.0.0.1:${port}/${ticket}`, ticket };
  }

  /** What is new for a page that is somewhere else. With its first question it begins to watch. */
  hear(ticket: string, seen: number): Promise<Heard> {
    const page = this.#far.get(ticket) ?? this.#welcome(ticket);
    if (seen > 0) void hear(page, { seen });
    return page.next();
  }

  async say({ ticket, drawing, ...said }: Said): Promise<void> {
    const page = this.#of(ticket);
    page.say(said);
    if (drawing !== undefined) await attempt(page, () => keepDrawing(page, Buffer.from(drawing, "base64")));
  }

  leave(ticket: string): void {
    const page = this.#far.get(ticket);
    if (!page) return;
    this.#far.delete(ticket);
    page.leave();
    void this.#leave(page);
  }

  #of(ticket: string): Far {
    const page = this.#far.get(ticket);
    if (!page) throw new Error("This page has left the device");
    return page;
  }

  #welcome(ticket: string): Far {
    const shown = this.#take(ticket);
    if (!shown) return this.#of(ticket);
    const page: Far = new Far(
      watcherOf(shown, this.#typesOn),
      (said) => hear(page, said),
      () => this.leave(ticket),
    );
    this.#far.set(ticket, page);
    void this.#show(page);
    return page;
  }

  /** Lifts what is down, and ends what was begun for the pages. */
  async close(): Promise<void> {
    await Promise.all([...this.#pages].map((page) => this.#leave(page)));
    (await this.#door)?.close();
  }

  /** Each lets in one page. */
  #take(ticket: string): Shown | undefined {
    const shown = this.#tickets.get(ticket);
    this.#tickets.delete(ticket);
    return shown;
  }

  #open(): Promise<Door> {
    const door = openDoor(PORTS, (ticket) => {
      const shown = this.#take(ticket);
      return shown && ((socket) => this.#enter(shown, socket));
    });
    // The next one tries again.
    door.catch(() => (this.#door = undefined));
    return door;
  }

  #enter(shown: Shown, socket: WebSocket): void {
    const page: Page = {
      data: watcherOf(shown, this.#typesOn),
      most: AHEAD,
      send: (news) => socket.send(news),
      sendBinary: (unit) => socket.send(unit),
      close: (code, why) => socket.close(code, why),
    };
    socket.on("message", (message: Buffer, isBinary) => {
      if (isBinary) return void attempt(page, () => keepDrawing(page, message));
      const said = fromText(message.toString());
      if (said) void hear(page, said);
    });
    socket.on("close", () => void this.#leave(page));
    void this.#show(page);
  }

  async #leave(page: Page): Promise<void> {
    if (!this.#pages.delete(page)) return;
    const { data } = page;
    const { scrcpy, shown } = data;
    // Nobody is there to lift them, or to stop the recording.
    for (const finger of data.fingers.values()) touch(data, { ...finger, touch: "up" });
    for (const code of data.keys) scrcpy?.say(control.key("up", code));
    const last: Promise<unknown>[] = [];
    if (data.recording) last.push(stopRecording(page, true));
    // Else it could still write over what is put back here.
    await data.turning?.stop();
    if (data.letTurn && shown.isReal) last.push(shell(shown.serial, "settings put system accelerometer_rotation 1"));
    await Promise.allSettled(last);
    data.gone.abort();
    data.more?.();
    scrcpy?.close();
  }

  async #show(page: Page): Promise<void> {
    this.#pages.add(page);
    const { data } = page;
    const { serial } = data.shown;
    const { signal } = data.gone;
    // The video takes seconds to begin. Until then there is one picture, of more than a megabyte: only on this computer.
    let hasVideo = false;
    if (!(page instanceof Far))
      void screenshot(serial).then(
        (png) => !hasVideo && !signal.aborted && page.sendBinary(Buffer.concat([Buffer.of(UNIT.still), png])),
        () => {},
      );
    void tellScreen(page);
    try {
      if (page instanceof Far) data.longest = Math.min(LONGEST, data.shown.longest ?? LONGEST);
      const start = (longest?: number) => this.#start(serial, signal, longest);
      if (page instanceof Far) data.enlarge = (longest) => enlarge(data, longest, start);
      let scrcpy = await start(data.longest);
      for (;;) {
        if (signal.aborted) return scrcpy.close();
        data.scrcpy = scrcpy;
        await this.#play(page, scrcpy, () => (hasVideo = true)).catch((error: unknown) => {
          if (!data.larger) throw error;
        });
        const larger = await data.larger;
        data.larger = undefined;
        if (!larger) throw new Error("The video has ended");
        scrcpy = larger;
      }
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      const reason = data.scrcpy ? await endOf(data.shown) : messageOf(error);
      if (reason === SHUT_DOWN) this.onShutDown?.(data.shown.id);
      const why = Buffer.from(reason);
      // There is no room for more than 123 bytes, and a letter that is cut becomes three.
      page.close(1011, why.subarray(0, 120).toString());
    }
  }

  /** Until its video ends. */
  async #play(page: Page, scrcpy: Awaited<ReturnType<Start>>, onVideo: () => void): Promise<void> {
    const { data } = page;
    let config: Uint8Array = new Uint8Array();
    for await (const packet of scrcpy.packets()) {
      if ("size" in packet) {
        data.size = packet.size;
        // It begins anew, so nothing of before is waited for.
        void tellScreen(page);
      } else if ("config" in packet) {
        ({ config } = packet);
        page.sendBinary(Buffer.concat([Buffer.of(UNIT.description), profileOf(config)]));
      } else {
        onVideo();
        const { picture, isKey } = packet;
        // A picture that others are made from comes with what the decoder has to know.
        page.sendBinary(
          isKey
            ? Buffer.concat([Buffer.of(UNIT.key), config, picture])
            : Buffer.concat([Buffer.of(UNIT.delta), picture]),
        );
        if (++data.ahead >= page.most) await new Promise<void>((go) => (data.more = go));
      }
      data.gone.signal.throwIfAborted();
    }
  }
}

/** With pictures that are larger. scrcpy cannot change that, so another one takes its place once it is there. */
function enlarge(data: Watcher, longest: number, start: (longest: number) => ReturnType<Start>): void {
  const wanted = Math.min(LONGEST, longest);
  // The device's own screen would go on again, which the person has turned off.
  if (wanted <= (data.longest ?? LONGEST) || data.larger || !data.scrcpy || data.isDark) return;
  const { signal } = data.gone;
  data.larger = start(wanted).then(
    (larger) => {
      if (signal.aborted || data.isDark) {
        larger.close();
        data.larger = undefined;
        return undefined;
      }
      for (const finger of data.fingers.values()) touch(data, { ...finger, touch: "up" });
      data.longest = wanted;
      data.scrcpy?.close();
      // It may be waiting for the page.
      data.more?.();
      return larger;
    },
    (error: unknown) => {
      console.error(error);
      data.larger = undefined;
      return undefined;
    },
  );
}

/** Why the screen of one that was shown has ended. */
async function endOf({ id, isReal }: Shown): Promise<string> {
  // When adb itself had ended, it knows of no device for a moment.
  for (let i = 0; i < END_TRIES; i++) {
    if (i > 0) await sleep(END_MS);
    const all = await devices().catch(() => []);
    if (all.some((one) => one.id === id && one.running)) return "The connection to the device broke off";
  }
  return isReal ? "The device is not connected any more" : SHUT_DOWN;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function tell(page: Page, news: ToPage): void {
  if (!page.data.gone.signal.aborted) page.send(JSON.stringify(news));
}

async function tellScreen(page: Page): Promise<void> {
  // Without it the page takes the device for one of the usual size.
  const screen = await screenOf(page.data.shown.serial).catch(() => undefined);
  tell(page, { screen: screen ?? null });
}

/** What the person asked for: they hear when it does not work. */
async function attempt(page: Page, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    tell(page, { failed: messageOf(error) });
  }
}

/** Answers when what comes next may be done. What is typed keeps its order by itself, and all else waits for it. */
function hear(page: Page, said: FromPage): Promise<unknown> | void {
  const { typing, gone } = page.data;
  if (!typing.busy || "seen" in said || "longest" in said || "speak" in said || "text" in said || "key" in said)
    return act(page, said);
  return typing.busy.then(() => gone.signal.aborted || act(page, said));
}

function act(page: Page, said: FromPage): void {
  const { data } = page;
  const { scrcpy, keys } = data;
  if ("seen" in said) {
    data.ahead = Math.max(0, data.ahead - said.seen);
    if (data.ahead < page.most) {
      data.more?.();
      data.more = undefined;
    }
  } else if ("longest" in said) data.enlarge?.(said.longest);
  else if ("speak" in said) data.speak?.(said.speak);
  else if ("touch" in said) touch(data, said);
  else if ("scroll" in said) {
    const { x, y, across, down } = said.scroll;
    scrcpy?.say(control.scroll({ x, y }, across, down, data.size));
  } else if ("key" in said) {
    if (said.key === "down") keys.add(said.code);
    else keys.delete(said.code);
    void data.typing.press([control.key(said.key, said.code, said.held)]);
  } else if ("text" in said) void attempt(page, () => data.typing.write(said.text));
  else if ("keep" in said) void attempt(page, async () => tell(page, { kept: await keep(said.keep) }));
  else if ("turn" in said) void attempt(page, async () => (page.data.turning ??= turning(page)).do(said.turn));
  else void attempt(page, () => deeds[said.do](page));
}

function touch(watcher: Watcher, said: Touch): void {
  watcher.scrcpy?.say(control.touch(said.touch, said.finger, said, watcher.size));
  if (said.touch === "up") watcher.fingers.delete(said.finger);
  else watcher.fingers.set(said.finger, said);
}

const screenshot = (serial: string) => runForBytes([sdk().adb, "-s", serial, "exec-out", "screencap", "-p"]);

function turning(page: Page): Latest<Rotation> {
  const { data } = page;
  const { serial } = data.shown;
  return new Latest(async (to, isWanted) => {
    data.letTurn ??= (await shell(serial, "settings get system accelerometer_rotation")).trim() === "1";
    if (!isWanted()) return;
    const hasTurned = await turnTo(serial, to, isWanted);
    if (!isWanted()) return;
    await tellScreen(page);
    if (!hasTurned) tell(page, { failed: "What is open does not turn" });
  });
}

const deeds: Record<Deed, (page: Page) => Promise<unknown>> = {
  notifications: async ({ data }) => data.scrcpy?.say(control.notifications),
  appearance: ({ data }) => changeAppearance(data.shown.serial),
  copy: async ({ data }) => {
    const text = data.scrcpy?.text();
    data.scrcpy?.say(control.copy);
    if (text) await setClipboard(await text);
  },
  paste: async ({ data }) => {
    const text = await clipboard();
    if (text) data.scrcpy?.say(control.paste(text));
  },
  screenshot: async (page) => {
    const { serial, name } = page.data.shown;
    const path = newFile("screenshot", name);
    await writeFile(path, await screenshot(serial));
    tell(page, { captured: "screenshot", path });
  },
  record: async (page) => {
    const { data } = page;
    if (data.recording) return;
    // Two could begin at once else, and one of them would never end.
    if (data.isBeginning) return;
    data.isBeginning = true;
    try {
      data.recording = await recordOn(data.shown.serial);
    } finally {
      data.isBeginning = false;
    }
    // The page has gone meanwhile.
    if (data.gone.signal.aborted) return stopRecording(page, true);
    tell(page, { recording: true });
    // Older devices stop after three minutes.
    void data.recording.ended.then(() => attempt(page, () => stopRecording(page)));
  },
  "stop-recording": (page) => stopRecording(page),
  elements: async (page) => {
    const { elements, app } = await elementsOf(page.data.shown.serial);
    tell(page, { elements, app });
  },
  sound: (page) =>
    lasting(page, "sound", async (signal, begun) => {
      for await (const piece of soundOf(page.data.shown.serial, signal)) {
        begun();
        page.sendBinary(Buffer.concat([Buffer.of(UNIT.sound), piece]));
      }
    }),
  "no-sound": async ({ data }) => stopLasting(data, "sound"),
  microphone: (page) =>
    lasting(page, "microphone", async (signal, begun) => {
      const microphone = await Microphone.open(page.data.shown.serial);
      const speak = (sound: string) => microphone.say(sound);
      if (!signal.aborted) page.data.speak = speak;
      const stopped = new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
      begun();
      if (!signal.aborted) await Promise.race([stopped, microphone.ended]);
      if (page.data.speak === speak) page.data.speak = undefined;
      microphone.close();
    }),
  "no-microphone": async ({ data }) => stopLasting(data, "microphone"),
  // When the page leaves, scrcpy turns it on again: nobody finds the device dark and unlocked.
  "screen-off": async ({ data }) => {
    data.isDark = true;
    data.scrcpy?.say(control.ownScreen(false));
  },
  "screen-on": async ({ data }) => {
    data.isDark = false;
    data.scrcpy?.say(control.ownScreen(true));
  },
  "shut-down": async ({ data }) => {
    if (!data.shown.isReal) await adb(data.shown.serial, "emu", "kill");
  },
};

/** Works until it is stopped or the page goes away, and the page hears when that begins and ends. */
async function lasting(
  page: Page,
  name: "sound" | "microphone",
  work: (signal: AbortSignal, begun: () => void) => Promise<void>,
): Promise<void> {
  const { data } = page;
  if (data[name]) return;
  const stop = (data[name] = new AbortController());
  const say = (isOn: boolean) => tell(page, name === "sound" ? { sound: isOn } : { microphone: isOn });
  let hasBegun = false;
  try {
    await work(AbortSignal.any([stop.signal, data.gone.signal]), () => {
      if (!hasBegun && data[name] === stop) say(true);
      hasBegun = true;
    });
  } finally {
    // Else it was stopped, and may have been begun anew.
    if (data[name] === stop) {
      data[name] = undefined;
      say(false);
    }
  }
}

function stopLasting(data: Watcher, name: "sound" | "microphone"): void {
  data[name]?.abort();
  data[name] = undefined;
}

/** `isLeft`: nobody is there to be asked where it is to go. */
async function stopRecording(page: Page, isLeft = false): Promise<void> {
  const { recording, shown } = page.data;
  if (!recording) return;
  page.data.recording = undefined;
  tell(page, { recording: false });
  const path = newFile("recording", shown.name);
  await recording.save(path);
  if (isLeft) await keep(path);
  else tell(page, { captured: "recording", path });
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);

async function keepDrawing(page: Page, picture: Uint8Array): Promise<void> {
  const begins = (kind: Buffer) => kind.equals(picture.subarray(0, kind.length));
  // From somewhere else it comes as a JPEG, which is much smaller.
  const isJpeg = begins(JPEG);
  if (!isJpeg && !begins(PNG)) throw new Error("The drawing is no picture");
  const path = newFile("drawing", page.data.shown.name, new Date(), isJpeg ? "jpg" : "png");
  await writeFile(path, picture);
  tell(page, { captured: "drawing", path });
}
