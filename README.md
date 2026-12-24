# Android simulator

An [MCP App](https://modelcontextprotocol.io/extensions/apps/overview) that shows an Android emulator, or a phone on a cable, beside a chat, in [Veynode](https://veynode.com) or any other program that shows MCP Apps: see it, touch it, type into it, and show the agent what you mean. The agent can use it too.

It needs [Bun](https://bun.sh), and Android's SDK with `platform-tools` and, for emulators, `emulator` and a device made in Android Studio or with `avdmanager`. The SDK is found where Android Studio or Homebrew puts it, or through `ANDROID_HOME`.

```bash
bun install
```

Then add it as an MCP server that is started with this command:

```bash
bun /path/to/android-simulator-mcp-app/src/main.ts
```

## What it does

- **Device**: every emulator of the SDK, and every device that adb is connected to. An emulator that is off is started when you choose it, without a window of its own.
- **Touch**: tap, swipe and scroll on the screen, and type once it has the focus. Drag with ⌥ (Alt) held for two fingers, right-click to go back.
- **Edit** and **Device** menus: undo, copy and paste with the computer's clipboard, notifications, rotate, light or dark, shut down.
- **A real device's own screen** can be turned off and on in the **Device** menu, while you go on using it here. It is dark then, not locked: its button turns the screen on, for anybody. When you leave, or the connection breaks off, the screen comes on again. While you watch a device that is on a cable or a charger it does not fall asleep; one without does after its usual time, if nobody touches it.
- **Screenshot and recording**: saved on the desktop, or in the folder that `SIMULATOR_FILES` names.
- **Pointer**: choose a button or a text on the screen, and the agent is told which one it is.
- **Pencil**: draw on the screen, and the agent is told where the picture is.

An agent gets three tools: `simulator` opens the App and lists the devices, `look` gives the accessibility tree of the screen (what each thing is, its label, place, value and states, and what it is in), and `act` taps, swipes, pinches, types, presses keys, rotates, and opens apps, addresses and `.apk` files.

## How it works

```
page (sandboxed frame) ── MCP, through the host ──▶ server ──▶ adb, emulator
        └──────── WebSocket, 127.0.0.1 only ───────▶ server ──▶ scrcpy's server, on the device
```

- `src/main.ts` builds the page into one HTML text and serves MCP over stdio.
- `src/server/`: `tools.ts` has the MCP tools, `agent.ts` what an agent does, `screens.ts` the WebSocket, `scrcpy.ts` starts scrcpy's server on the device, `awake.ts` keeps it from falling asleep, `typing.ts` and `keyboard.ts` write on it, `packets.ts` and `control.ts` speak its protocol, `elements.ts` reads what is on the screen.
- `src/page/`: plain TypeScript. `main.ts` puts it together, `device.ts` has the frame, the zoom and the turn, `screen.ts` the video, `input.ts` touches and keys, `marks.ts` choosing and drawing.
- `src/messages.ts`: what the two say to each other.

The WebSocket takes a page only with a ticket that it got through its host, and each ticket once: any other page in a browser could reach the port too.

`vendor/scrcpy-server-v5.0.1` is the server of [scrcpy](https://github.com/Genymobile/scrcpy), as released, under the Apache License 2.0 in `vendor/scrcpy-LICENSE`. It runs on the device while a page or an agent uses it, and leaves nothing there. `device/look.jar` is our own, built from `Look.java` beside it with `bun run build:device`, and reads what is on the screen.

The robot in `src/server/logo.svg` is reproduced from work created and shared by Google, and used according to the terms of the [Creative Commons 3.0 Attribution License](https://creativecommons.org/licenses/by/3.0/).

**On a phone**, or on another computer, the page cannot reach that address. The host then carries the same video and touches, with two tools that no agent sees: the page always has a few calls of `hear` open for what is new, and tells with `say` what the person does. Touches come in bundles that way, so `pace.ts` does them with the pauses they were made in. Two fingers are two fingers there, and **Type** brings up the phone's keyboard. Screenshots and recordings are saved on the computer, whose clipboard copy and paste use too.

What a page says is checked before any of it reaches the device (`from-page.ts`), and what apps show is quoted in the tree, so that no text of theirs can hide something or add a line. It is still text of theirs: an agent should not take it for instructions.

## Limits

- By way of the host the screen needs a good connection while much of it moves: about 11 Mbit a second for a list that scrolls without end, next to nothing while it rests. On a slow one there are fewer pictures.
- An emulator makes the video without help of the graphics card. On a busy computer it is less smooth.
- Text that needs an input method, such as Chinese, cannot be typed on a computer's keyboard: paste it. A phone's keyboard writes it.
- What a phone's keyboard or an agent writes is pasted when it is not plain English, or when the device's own keyboard is not an English one, as a Chinese one would take the letters for Pinyin. It then takes the place of what was in the device's clipboard.
- No sound.
- Whether a device's own screen can be turned off depends on the device, and nothing tells here when it stays on. A Pixel 6 and an emulator do it.
- The tree has what apps tell accessibility: a game or a drawn canvas may tell nothing. A picture helps then.
- Tried on a Mac with Apple silicon, with an emulator with Android 16 and a Pixel 6 with Android 17. Not yet tried: other real devices, Windows and Linux, and the page on a real phone (only in a page as small as one, on a connection made slower).

## Development

`bun run check` runs the types, the lint, the format and the tests.
