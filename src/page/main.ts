import {
  type Device as Known,
  type Devices,
  type Element,
  KEY,
  type Missing,
  type Opened,
  type Rotation,
  type Screen,
  type Started,
  type ToPage,
  type Watch,
} from "../messages";
import { toast } from "sonner";
import { Aim } from "./aim";
import { Device } from "./device";
import {
  addFilm,
  addPicture,
  call,
  connect,
  keep,
  LateError,
  note,
  notify,
  putInChat,
  takesFilms,
  takesPictures,
} from "./host";
import { Own } from "./own";
import { listen, placeOf } from "./input";
import { messageOf as messageOfKey } from "./keys";
import { describe, Drawing, drawSmall, elementAt, pictureOf } from "./marks";
import { Painter } from "./painter";
import { beFar, isFar, type Watching, watch } from "./screen";
import { openMicrophone, openPlayer, type Player } from "./sound";
import { type Actions, type Captured, now, set, type State, type Words } from "./store";
import { holdAt, typing } from "./typing";
import { drawRows } from "./view/rows";

/** What is on the screen is asked again this long after an answer, while something of it is being chosen. */
const LOOK_MS = 700;
/** A connection that was lost is tried again this often, and so long after the last time. */
const TRIES = 10;
const TRY_MS = 1500;
/** With no picture for so long it is tried once more, and then the person hears of it. */
const PICTURE_MS = 20_000;
/** A cold emulator takes minutes, of which the server waits for a part each time. */
const START_MS = 60_000;
/** At once, but not again so soon after that. */
const QUICK_MS = 5000;
/** What the server says when nothing went wrong with it. */
const ENDED = new Set(["The emulator was shut down", "The device is not connected any more"]);
/** What is missing is looked for this often: an installation takes minutes. */
const MISSING_MS = 5000;
/** The first picture waits at most so long to hear how large the device is, or it would change its size at once. */
const KNOWN_MS = 2500;
/** The size is settled after this. */
const ASK_MS = 300;
/** Of the pictures that are asked for, the longer side: in such steps, and at least so many pixels. */
const STEP = 160;
const LEAST = 640;
/** So many pixels for a point: on a phone, held as it is, nobody sees more of a moving picture. */
const DENSE = 2;

const one = <Kind extends HTMLElement>(selector: string) => document.querySelector<Kind>(selector)!;
const root = document.documentElement;
/** What the person sees and touches of the simulator. */
const canvas = one("#picture");
const painter = new Painter(canvas);
const box = one("#device");
const picked = one("#picked");
const field = one<HTMLTextAreaElement>("#screen textarea");
let watching: Watching | undefined;
let screen: Screen | undefined;
/** What the device plays is heard here. */
let player: Player | undefined;
/** Stops hearing the person. */
let hush: (() => void) | undefined;
/** Which attempt to show one this is: an answer to an earlier one is late. */
let attempt = 0;
/** Whose last picture is on the canvas. */
let seen: string | undefined;
/** How often a connection that was lost is still tried. */
let tries = 1;
let triedAt = -Infinity;
/** Only when the person wants to see it: not one that was shut down, because its page is scrolled into sight. */
let mayStart = true;
const own = new Own(keep);
/** While something of the screen is being chosen, one question after the other. */
let looking: ReturnType<typeof setTimeout> | undefined;
let isAsking = false;
let asking: ReturnType<typeof setTimeout> | undefined;
/** The longer side of the screen as it is seen, and of the pictures that the server was asked for. */
let longest: number | undefined;
let asked = 0;
let elements: { all: Element[]; app: string } = { all: [], app: "" };

/** Of the picture in pixels. */
const sizeNow = () => painter.shown ?? { width: 1, height: 1 };

const send: Watching["send"] = (message) => watching?.send(message);
const act: Actions["act"] = (deed) => {
  // The last picture stays until the emulator has ended, which can take long.
  if (deed === "shut-down" && watching) toast.info("Shutting down…");
  send({ do: deed });
};
const press: Actions["press"] = (key) => {
  send({ key: "down", code: KEY[key] });
  send({ key: "up", code: KEY[key] });
};
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// What is shown

const device = new Device(send, (zoom, scale, seenLongest) => {
  set({ zoom, scale });
  longest = seenLongest || undefined;
  clearTimeout(asking);
  asking = setTimeout(askAnew, ASK_MS);
});
const aim = new Aim<Rotation>();
const drawing = new Drawing(one<HTMLCanvasElement>("#drawing"), () => painter.shown);
listen(
  canvas,
  send,
  () => now().mode === "use",
  () => device.scale,
);
typing(field, send, () => {
  root.toggleAttribute("data-typing", isTyping());
  set({ isTyping: isTyping() });
});
const isTyping = () => document.activeElement === field;
// It stays while something on the device is touched, such as the next field.
canvas.addEventListener("mousedown", (event) => isTyping() && event.preventDefault());

/** Pictures as large as the device is seen here: each pixel more is memory, battery and data of a phone. */
function needed(): number {
  const { clientWidth, clientHeight } = document.querySelector("main")!;
  // Before the first one is seen: most are twice as high as they are wide.
  const side = longest ?? Math.min(clientHeight, 2 * clientWidth);
  return Math.max(LEAST, Math.ceil((side * Math.min(devicePixelRatio, DENSE)) / STEP) * STEP);
}

function askAnew(): void {
  if (!isFar() || !now().isSeen) return;
  const next = needed();
  // For another size the video begins anew, so only when they are too small.
  if (next <= asked) return;
  asked = next;
  send({ longest: next });
}

/** In place of the device. */
function say(words: Words): void {
  box.hidden = true;
  seen = undefined;
  set({ words, isSeen: false });
}

/** While something is on its way. The last picture of the same device stays, but is faint. */
function wait(title: string): void {
  if (seen === undefined || seen !== now().chosen?.id) box.hidden = true;
  box.inert = true;
  set({ words: { kind: "busy", title }, isSeen: false });
}

function stop(): void {
  attempt++;
  watching?.leave();
  watching = undefined;
  aim.forget();
  clearTimeout(looking);
  isAsking = false;
  screen = undefined;
  silence();
  stopSpeaking();
  setMode("use");
  set({ isConnected: false, recording: false, since: undefined });
}

function listenIn(): void {
  if (player) {
    act("no-sound");
    return silence();
  }
  player = openPlayer(isFar(), (why) => {
    act("no-sound");
    silence();
    toast.error(why);
  });
  set({ hears: true });
  act("sound");
}

function silence(): void {
  player?.close();
  player = undefined;
  set({ hears: false });
}

async function speak(): Promise<void> {
  if (hush) {
    act("no-microphone");
    return stopSpeaking();
  }
  const mine = attempt;
  try {
    const close = await openMicrophone(send, () => {
      act("no-microphone");
      stopSpeaking();
    });
    if (mine !== attempt || hush) return close();
    hush = close;
    set({ speaks: true });
    act("microphone");
  } catch (error) {
    const isRefused = error instanceof DOMException && error.name === "NotAllowedError";
    toast.error(isRefused ? "The browser does not let this page use the microphone" : messageOf(error));
  }
}

function stopSpeaking(): void {
  hush?.();
  hush = undefined;
  set({ speaks: false });
}

/** Looks which devices there are, and shows the one that was chosen, or else the first that runs. */
async function show(): Promise<void> {
  stop();
  const mine = attempt;
  if (typeof VideoDecoder === "undefined") {
    return say({ kind: "failed", title: "This browser cannot show the screen", text: "It has no WebCodecs." });
  }
  wait("Connecting…");
  try {
    const told = await call<Opened>("open", { id: now().chosen?.id ?? own.id, longest: (asked = needed()) });
    if (mine !== attempt) return;
    const { devices } = told;
    const chosen = devices.find(({ id }) => id === told.shown);
    set({ devices, chosen });
    if (chosen) own.show(chosen.id);
    if (told.missing) return sayMissing(told.missing);
    if (!chosen) {
      const text = "Choose one, and it is started.";
      const isGone = devices.some((known) => known.running);
      const title = isGone ? "This tab's device is not there any more" : "No Android emulator is running";
      return say({ kind: "off", title, text, action: "Look again" });
    }
    if (!chosen.running) {
      if (!mayStart && !told.isStarting)
        return say({ kind: "off", title: "The emulator was shut down", action: "Start again" });
      wait(`Starting ${chosen.name}…`);
      while (!(await call<Started>("start", { id: chosen.id }, START_MS)).isReady) if (mine !== attempt) return;
      if (mine !== attempt) return;
      const running = { ...chosen, running: true };
      set({ chosen: running, devices: devices.map((one) => (one === chosen ? running : one)) });
    }
    const way = told.watch ?? (await call<Watch>("watch", { id: chosen.id, longest: asked }));
    if (mine !== attempt) return;
    canvas.ariaLabel = `The screen of ${chosen.name}`;
    let isSeen = false;
    let isKnown = false;
    let isCovered = true;
    const uncover = () => {
      if (mine !== attempt) return;
      isCovered = false;
      seen = chosen.id;
      device.show(screen, sizeNow());
      box.hidden = false;
      box.inert = false;
      set({ words: undefined, isSeen: true });
    };
    watching = watch(way, painter, {
      onPicture: () => {
        const isFirst = !isSeen;
        isSeen = true;
        tries = 0;
        mayStart = false;
        // It may have been out of sight all the while.
        if (isFirst) see();
        if (isKnown || !isCovered) uncover();
        else if (isFirst) setTimeout(() => isCovered && uncover(), KNOWN_MS);
      },
      onNews: (news) => {
        hear(news);
        if (!("screen" in news)) return;
        isKnown = true;
        if (isSeen && isCovered) uncover();
      },
      onSound: (piece) => player?.play(piece),
      onEnd: (why, isLost) => {
        stop();
        if (isSeen) tries = isLost ? TRIES : 0;
        if (isLost && (document.hidden || !isThere)) {
          isAway = true;
          return wait("Connecting…");
        }
        if (isLost) tryAgain(new Error(why));
        else {
          const action = chosen.isReal ? "Try again" : "Start again";
          const title = `The connection to the ${chosen.isReal ? "device" : "emulator"} broke off`;
          if (why && !ENDED.has(why)) say({ kind: "failed", title: "The screen is gone", text: why, action });
          else say({ kind: "off", title: why || title, action });
        }
      },
    });
    set({ isConnected: true });
    setTimeout(() => {
      if (mine !== attempt || isSeen) return;
      stop();
      tryAgain(new LateError("No picture comes from the device. The computer may be very busy"));
    }, PICTURE_MS);
  } catch (error) {
    if (mine === attempt) tryAgain(error);
  }
}

/** What has to be installed first. It is looked for again and again, and shown once it is there. */
function sayMissing({ what: text, ask }: Missing): void {
  say({ kind: "missing", title: "Something is missing", text, ask, action: ask && "Look again" });
  if (ask !== undefined) lookLater(text);
}

function lookLater(what: string): void {
  const mine = attempt;
  setTimeout(async () => {
    if (mine !== attempt) return;
    const told = await call<Devices>("simulator").catch(() => undefined);
    if (mine !== attempt) return;
    if (!told || told.missing?.what === what) lookLater(what);
    else void show();
  }, MISSING_MS);
}

/** By itself, while a connection that was there may come back: a phone loses it whenever it sleeps. */
function tryAgain(why: unknown): void {
  // Each time took long already.
  if (why instanceof LateError) tries = Math.min(tries, 1);
  const text = messageOf(why);
  if (tries === 0) return say({ kind: "failed", title: "The device cannot be shown", text, action: "Try again" });
  tries--;
  wait("Connecting…");
  const mine = attempt;
  const isQuick = performance.now() - triedAt > QUICK_MS;
  if (isQuick) triedAt = performance.now();
  setTimeout(() => mine === attempt && void show(), isQuick ? 0 : TRY_MS);
}

function hear(news: ToPage): void {
  if ("screen" in news) {
    screen = news.screen ?? screen;
    if (now().isSeen) device.show(screen, sizeNow());
  } else if ("recording" in news) {
    const { recording } = news;
    set({ recording, since: recording && isAsked ? Date.now() : undefined });
    isAsked = false;
  } else if ("sound" in news) {
    if (!news.sound) silence();
  } else if ("microphone" in news) {
    if (news.microphone) toast.success(`${now().chosen?.name ?? "The device"} hears you`);
    else stopSpeaking();
  } else if ("elements" in news) {
    elements = { all: news.elements, app: news.app };
    canvas.style.cursor = "";
    set({ canPick: true });
    isAsking = false;
    clearTimeout(looking);
    if (now().mode === "pick") looking = setTimeout(look, LOOK_MS);
  } else if ("failed" in news) {
    isAsked = false;
    isAsking = false;
    see();
    toast.error(news.failed);
    if (now().mode === "pick") setMode("use");
  } else if ("kept" in news) toast.success(`Saved in ${news.kept.split(/[\\/]/).at(-2)} on the computer`);
  else if (news.captured === "drawing")
    tellAgent(`The person drew on a picture of the screen of ${nameOf(now().chosen)}. It is in ${news.path}`);
  else {
    offer(news.captured, news.path);
    // The recording was what kept a page that is out of sight.
    see();
  }
}

function offer(kind: Captured["kind"], path: string): void {
  const small = document.createElement("canvas");
  const { shown } = painter;
  if (shown) drawSmall(small, shown);
  const picture = shown && kind === "screenshot" && takesPictures() ? pictureOf([shown], isFar()) : undefined;
  // Whoever adds it to the chat hears of it.
  picture?.catch(() => {});
  set({ captured: { kind, path, of: nameOf(now().chosen), small: small.toDataURL(), picture } });
}

const nameOf = (known: Known | undefined) =>
  known ? `the Android ${known.isReal ? "device" : "emulator"} ${known.name} (${known.system})` : "the Android device";

const tellAgent = (text: string): void => add(note(text));

function add(adding: Promise<unknown>): void {
  adding.then(
    () => toast.success("Added to the chat"),
    (error) => toast.error(messageOf(error)),
  );
}

// What the rows around it do

/** `by`: 1 for a quarter to the right, -1 to the left, which is how Android counts them. */
function turn(by: 1 | -1): void {
  device.next = aim.next(device.rotation, (from) => ((from - by + 4) % 4) as Rotation);
  send({ turn: device.next });
}

const shortcut: Actions["shortcut"] = (key) => {
  for (const type of ["keydown", "keyup"]) {
    const message = messageOfKey({
      key,
      type,
      shiftKey: key !== key.toLowerCase(),
      altKey: false,
      ctrlKey: true,
      metaKey: false,
    });
    if (message) send(message);
  }
};

/** The person began to record here, so that it is known since when. */
let isAsked = false;

const actions: Actions = {
  act,
  press,
  shortcut,
  choose(known) {
    const { chosen, isConnected } = now();
    own.choose(known.id);
    if (known.id === chosen?.id && isConnected) return;
    set({ chosen: known });
    mayStart = true;
    void show();
  },
  refresh() {
    call<Devices>("simulator").then(
      ({ devices }) => set({ devices }),
      () => {},
    );
  },
  look() {
    tries = 1;
    mayStart = true;
    void show();
  },
  ask(prompt) {
    putInChat(prompt).then(toast.success, (error) => toast.error(messageOf(error)));
  },
  rotate: turn,
  listen: listenIn,
  speak: () => void speak(),
  record() {
    isAsked = !now().recording;
    act(isAsked ? "record" : "stop-recording");
  },
  zoom: (zoom) => device.set(zoom),
  frame() {
    device.frame(!device.framed, sizeNow());
    set({ framed: device.framed });
  },
  type: () => (isTyping() ? field.blur() : field.focus({ preventScroll: true })),
  mode: setMode,
  undo: () => drawing.undo(),
  clear: () => drawing.clear(),
  giveDrawing: () => void giveDrawing(),
  give() {
    const { captured } = now();
    set({ captured: undefined });
    if (captured?.picture) add(captured.picture.then(addPicture));
    else if (captured) {
      const { kind, of, path } = captured;
      const tell = () => note(`The person made a ${kind} of ${of}. It is in ${path}`);
      // Where the chat refuses it, the agent hears at least where it is.
      add(kind === "recording" && takesFilms() ? addFilm(path).catch(tell) : tell());
    }
  },
  keep() {
    if (!watching) return void toast.error("The device is not connected");
    const { captured } = now();
    set({ captured: undefined });
    if (captured) send({ keep: captured.path });
  },
  drop: () => set({ captured: undefined }),
};
drawRows(actions);

function setMode(mode: State["mode"]): void {
  if (now().mode === "draw") drawing.close();
  set({ mode, canPick: false });
  if (mode !== "use") field.blur();
  pick(undefined);
  // The first answer takes a second or more.
  canvas.style.cursor = mode === "pick" ? "progress" : "";
  elements = { all: [], app: "" };
  if (mode === "draw") drawing.open();
  if (mode === "pick") look();
}

function look(): void {
  clearTimeout(looking);
  if (now().mode !== "pick" || isAsking) return;
  isAsking = true;
  act("elements");
}

async function giveDrawing(): Promise<void> {
  if (now().mode !== "draw") return;
  if (drawing.isEmpty) return void toast.info("Draw something first");
  // The mode ends at once: a second press would give it again, and another device may be shown before it is made.
  const to = watching;
  const picture = drawing.picture(isFar());
  setMode("use");
  if (takesPictures()) add(picture.then(addPicture));
  else to?.send(await picture);
}

/** Marks an element, and says what it is. */
function pick(element: Element | undefined): void {
  const label = one("#label");
  picked.hidden = !element;
  label.hidden = !element;
  if (!element) return;
  const { x, y, width, height } = element;
  const percent = (part: number) => `${part * 100}%`;
  Object.assign(picked.style, { left: percent(x), top: percent(y), width: percent(width), height: percent(height) });
  label.textContent = element.label || element.kind;
  const box = picked.getBoundingClientRect();
  const room = one("#room").getBoundingClientRect();
  const above = box.top - room.top - label.offsetHeight - 2;
  label.style.top = `${above > 0 ? above : box.bottom - room.top + 2}px`;
  label.style.left = `${Math.max(0, Math.min(box.left - room.left, room.width - label.offsetWidth))}px`;
}
canvas.addEventListener("pointermove", (event) => {
  if (now().mode === "pick") pick(elementAt(elements.all, placeOf(canvas, event)));
});
canvas.addEventListener("pointerleave", () => pick(undefined));
canvas.addEventListener("click", (event) => {
  if (now().mode !== "pick") return;
  const element = elementAt(elements.all, placeOf(canvas, event));
  if (!element) return;
  const app = elements.app && ` in the app ${elements.app}`;
  tellAgent(`The person chose this${app} on the screen of ${nameOf(now().chosen)}: ${describe(element)}`);
  setMode("use");
});
const OPEN_MENU =
  ":is([data-slot$=-menu-content], [data-slot=menubar-content], [data-slot=combobox-content])[data-open]";
addEventListener(
  "keydown",
  (event: KeyboardEvent) => {
    // An open menu is closed first.
    if (event.key !== "Escape" || now().mode === "use" || document.querySelector(OPEN_MENU)) return;
    event.stopPropagation();
    setMode("use");
  },
  { capture: true },
);

// The host

/** Out of sight for so long it stops, and the device's screen is no work for the computer then. */
const AWAY_MS = 1000;
let leaving: ReturnType<typeof setTimeout> | undefined;
let isAway = false;
let isThere = true;
const see = () => {
  clearTimeout(leaving);
  // On a phone somebody's data would go on being used. Elsewhere a window may only be covered by another.
  if (!isThere || (document.hidden && isFar())) {
    leaving = setTimeout(() => {
      // What is being recorded goes on, though nobody looks.
      if (now().recording) return watching?.rest(true);
      isAway = true;
      stop();
    }, AWAY_MS);
    return;
  }
  watching?.rest(false);
  if (!isAway) return;
  isAway = false;
  // On a phone the connection of whoever shows this is made anew at the same time.
  tries = TRIES;
  void ready.then(show);
};
new IntersectionObserver((looks) => {
  isThere = looks.at(-1)!.isIntersecting;
  see();
}).observe(document.body);
document.addEventListener("visibilitychange", see);
addEventListener("online", () => {
  if (!isFar() || document.hidden || !isThere || now().words?.kind !== "failed") return;
  tries = TRIES;
  void show();
});

function showTheme(theme: State["theme"]): void {
  root.classList.toggle("dark", theme === "dark");
  set({ theme });
}
// Until the host says which, and if it never does.
const isDark = matchMedia("(prefers-color-scheme: dark)");
const followSystem = () => showTheme(isDark.matches ? "dark" : "light");
followSystem();
isDark.addEventListener("change", followSystem);

type Context = {
  "veynode/field-middle"?: number;
  theme?: string;
  displayMode?: string;
  platform?: string;
  styles?: { variables?: Record<string, string> };
  safeAreaInsets?: Record<string, number>;
};
const ready = connect({
  onContext: ({ theme, platform, displayMode, styles, safeAreaInsets, "veynode/field-middle": middle }: Context) => {
    if (middle !== undefined) holdAt(middle);
    if (platform === "mobile") beFar();
    if (theme) root.style.colorScheme = theme;
    if (theme === "light" || theme === "dark") {
      isDark.removeEventListener("change", followSystem);
      showTheme(theme);
    }
    for (const [name, value] of Object.entries(styles?.variables ?? {})) root.style.setProperty(name, value);
    if (safeAreaInsets?.bottom !== undefined) root.style.setProperty("--bottom", `${safeAreaInsets.bottom}px`);
    if (displayMode !== undefined) {
      root.toggleAttribute("data-inline", displayMode === "inline");
      set({ isInline: displayMode === "inline" });
    }
  },
  onAllowed: ({ microphone }) => set({ canSpeak: microphone !== undefined }),
  onKept: (state) => {
    own.restore(state);
    // It may be off by now, and opening a tab anew is no reason to start one more.
    if (own.id !== undefined) mayStart = false;
  },
  onResult: (result) => {
    if (!own.brought(result) || now().chosen?.id === own.id) return;
    // A host says it again at each reload, when that one may long be off: only one that is on its way is waited for.
    mayStart = false;
    set({ chosen: undefined });
    // One that is out of sight for long connects only once it is seen.
    if (!isAway) void show();
  },
  onEnd: stop,
});
// Not once it is seen: a browser may say so only seconds later.
void ready.then(() => {
  if (root.hasAttribute("data-inline")) notify("ui/notifications/size-changed", { height: root.offsetHeight });
  return show();
});
