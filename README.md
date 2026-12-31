<h1><img src="https://raw.githubusercontent.com/Veynode/android-simulator-mcp-app/main/docs/card.webp" width="100%" alt="Android simulator"></h1>

[![Check](https://github.com/Veynode/android-simulator-mcp-app/actions/workflows/check.yml/badge.svg)](https://github.com/Veynode/android-simulator-mcp-app/actions/workflows/check.yml) [![npm](https://img.shields.io/npm/v/@veynode/android-simulator-mcp-app)](https://www.npmjs.com/package/@veynode/android-simulator-mcp-app) [![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![Veynode/android-simulator-mcp-app MCP server](https://glama.ai/mcp/servers/Veynode/android-simulator-mcp-app/badges/score.svg)](https://glama.ai/mcp/servers/Veynode/android-simulator-mcp-app)

An [MCP App](https://modelcontextprotocol.io/extensions/apps/overview) that shows an Android emulator, or a phone on a cable, beside a chat. See it, touch it, type into it, and point out to the agent what you mean. The agent can use it too: it reads the screen, taps, types and opens your app by itself.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Veynode/android-simulator-mcp-app/main/docs/dark.png">
  <img alt="An Android phone in the App, with its menus above it and the tools below" src="https://raw.githubusercontent.com/Veynode/android-simulator-mcp-app/main/docs/light.png">
</picture>

## Install

It needs [Node.js](https://nodejs.org) 22 or newer, and Android's SDK with `platform-tools` and, for emulators, `emulator` and a device made in Android Studio or with `avdmanager`. The SDK is found where Android Studio or Homebrew puts it, or through `ANDROID_HOME`. If something of the SDK is missing, the App says what, and **Ask the agent to set it up** puts the request for it into the chat.

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=android-simulator&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkB2ZXlub2RlL2FuZHJvaWQtc2ltdWxhdG9yLW1jcC1hcHBAbGF0ZXN0Il19) [![Install in VS Code](https://img.shields.io/badge/VS_Code-Install-0098FF)](https://insiders.vscode.dev/redirect/mcp/install?name=android-simulator&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40veynode%2Fandroid-simulator-mcp-app%40latest%22%5D%7D)

**[Veynode](https://veynode.com)**: Settings, MCP servers, +, and this as the command:

```text
npx -y @veynode/android-simulator-mcp-app@latest
```

**Claude Code**:

```bash
claude mcp add android-simulator -- npx -y @veynode/android-simulator-mcp-app@latest
```

**Any other program**, in its list of MCP servers:

```json
{
  "mcpServers": {
    "android-simulator": {
      "command": "npx",
      "args": ["-y", "@veynode/android-simulator-mcp-app@latest"]
    }
  }
}
```

On Windows the command is `cmd`, with `/c` and `npx` in front of the other arguments.

Then ask the agent to show you the simulator. [These programs](https://modelcontextprotocol.io/extensions/client-matrix) show MCP Apps; it was tried in Veynode. In one that does not, such as a terminal, the agent can still use its tools.

## What it does

- **Device**: every emulator of the SDK, and every device that adb is connected to. An emulator that is off is started when you choose it, without a window of its own.
- **Touch**: tap, swipe and scroll on the screen, and type once it has the focus. Drag with ⌥ (Alt) held for two fingers, right-click to go back.
- **Edit** and **Device** menus: undo, copy and paste with the computer's clipboard, notifications, rotate, light or dark, shut down.
- **Sound** in the **Device** menu plays here what the device plays, which is silent itself meanwhile. **Speak into its microphone** gives its apps your voice in place of what is around it, for as long as it is on.
- **A real device's own screen** can be turned off and on in the **Device** menu, while you go on using it here. It is dark then, not locked: its button turns the screen on, for anybody. When you leave, or the connection breaks off, the screen comes on again. While you watch a device that is on a cable or a charger it does not fall asleep; one without does after its usual time, if nobody touches it.
- **Screenshot and recording**: what you took is shown small above the tools. Add it to the chat, so that the agent can look at it, or save it on the computer: in Downloads, or in the folder that `SIMULATOR_FILES` names. What you do neither with stays in a temporary folder, which the system clears.
- **Pointer**: choose a button or a text on the screen, and the agent is told which one it is.
- **Pencil**: draw on the screen, and the agent is told where the picture is.

An agent gets three tools: `simulator` opens the App and lists the devices, `look` gives the accessibility tree of the screen (what each thing is, its label, place, value and states, and what it is in), and `act` taps, swipes, pinches, types, presses keys, rotates, and opens apps, addresses and `.apk` files.

## How it works

```
page (sandboxed frame) ── MCP, through the host ──▶ server ──▶ adb, emulator
        └──────── WebSocket, 127.0.0.1 only ───────▶ server ──▶ scrcpy's server, on the device
```

- `src/main.ts` builds the page into one HTML text and serves MCP over stdio.
- `src/server/`: `tools.ts` has the MCP tools, `agent.ts` what an agent does, `screens.ts` the WebSocket, `scrcpy.ts` starts scrcpy's server on the device, `awake.ts` keeps it from falling asleep, `typing.ts` and `keyboard.ts` write on it, `packets.ts` and `control.ts` speak its protocol, `microphone.ts` gives the device a voice, `elements.ts` reads what is on the screen.
- `src/page/`: `view/` draws the rows around the device with React and [shadcn/ui](https://ui.shadcn.com), whose components are in `components/ui/`, from what `store.ts` holds. The device itself is plain TypeScript. `main.ts` puts it together, `device.ts` has the frame, the zoom and the turn, `screen.ts` the video, which `painter.ts` draws, `sound.ts` what is heard and spoken, `input.ts` touches and keys, `marks.ts` choosing and drawing.
- `src/messages.ts`: what the two say to each other.

The WebSocket takes a page only with a ticket that it got through its host, and each ticket once: any other page in a browser could reach the port too.

**On a phone**, or on another computer, the page cannot reach that address. The host then carries the same video and touches, with two tools that no agent sees: the page always has a few calls of `hear` open for what is new, and tells with `say` what the person does. Touches come in bundles that way, so `pace.ts` does them with the pauses they were made in. Two fingers are two fingers there, and **Type** brings up the phone's keyboard. Screenshots and recordings are saved on the computer, whose clipboard copy and paste use too.

What a page says is checked before any of it reaches the device (`from-page.ts`), and what apps show is quoted in the tree, so that no text of theirs can hide something or add a line. It is still text of theirs: an agent should not take it for instructions.

## Limits

- By way of the host the screen needs a good connection while much of it moves: about 11 Mbit a second for a list that scrolls without end, next to nothing while it rests. On a slow one there are fewer pictures.
- An emulator makes the video without help of the graphics card. On a busy computer it is less smooth.
- Text that needs an input method, such as Chinese, cannot be typed on a computer's keyboard: paste it. A phone's keyboard writes it.
- What a phone's keyboard or an agent writes is pasted when it is not plain English, or when the device's own keyboard is not an English one, as a Chinese one would take the letters for Pinyin. It then takes the place of what was in the device's clipboard.
- Sound needs Android 11 or newer, and the microphone Android 13. For the microphone the program that shows the App has to let its page use yours, as MCP Apps ask for it (`permissions.microphone`): the menu has no row for it where it does not. Both were tried on an emulator with Android 16 only.
- Whether a device's own screen can be turned off depends on the device, and nothing tells here when it stays on. A Pixel 6 and an emulator do it.
- The tree has what apps tell accessibility: a game or a drawn canvas may tell nothing. A picture helps then.
- Tried on a Mac with Apple silicon, with an emulator with Android 16 and a Pixel 6 with Android 17. On Windows and Linux only the start of the server is tried. Not yet tried: other real devices, and the page on a real phone (only in a page as small as one, on a connection made slower).

## Development

With [Bun](https://bun.sh):

```bash
bun install
bun run check   # the types, the lint, the tests and the format
bun src/main.ts # the server, as it is in src
```

A release is a tag with the version of `package.json`:

```bash
npm version minor && git push --follow-tags
```

[release.yml](.github/workflows/release.yml) then checks and packs it, installs and starts what it has packed, and gives it to npm, to GitHub's releases and to the MCP Registry.

## Who makes it

It comes from [Veynode](https://veynode.com), a free and open-source app ([source](https://github.com/Veynode/veynode)) for coding agents on all your computers, which shows [MCP Apps](https://veynode.com/mcp-apps) beside a chat, also on a phone.

## Licence

[MIT](LICENSE), but for these:

- `vendor/scrcpy-server-v5.0.1` is the server of [scrcpy](https://github.com/Genymobile/scrcpy), as released, under the Apache License 2.0 in `vendor/scrcpy-LICENSE`. It runs on the device while a page or an agent uses it, and leaves nothing there. `device/look.jar`, which reads what is on the screen, and `device/speak.jar`, which speaks into the microphone, are our own: they are built from `Look.java` and `Speak.java` beside them with `bun run build:device`.
- The robot in `src/server/logo.svg` is reproduced from work created and shared by Google, and used according to the terms of the [Creative Commons 3.0 Attribution License](https://creativecommons.org/licenses/by/3.0/).

This is not made or endorsed by Google. Android and Pixel are trademarks of Google LLC.
