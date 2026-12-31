import { expect, test } from "bun:test";

import { Typing } from "./typing";

/** `said`: what the device was told, and when. Its app reads what is pasted after 50 ms. */
function trial(leavesLetters: boolean, pastedFrom?: number) {
  let time = 0;
  const sleep = (ms: number) => {
    time += ms;
    return Promise.resolve();
  };
  const said: [number, string][] = [];
  const say = (message: Buffer) => {
    const [kind, up, , , , code] = message;
    if (kind === 1) said.push([time, `type ${message.toString("utf8", 5)}`]);
    else if (kind === 9) said.push([time, `paste ${message.toString("utf8", 14)}`]);
    else if (up === 0) said.push([time, code === 67 ? "delete" : "return"]);
  };
  const device = {
    leavesLetters: () => Promise.resolve(leavesLetters),
    untilRead: (at: number) => sleep(Math.max(0, at + 50 - time)),
  };
  return { typing: new Typing(say, device, { now: () => time, sleep }, pastedFrom), said };
}

test("keeps letters, keys and what is pasted so far apart that none overtakes another", async () => {
  const { typing, said } = trial(true);
  await typing.write("ab");
  await Promise.all(["\b\b", "\u4F60\n\u597D", "c\n"].map((text) => typing.write(text)));
  expect(said).toEqual([
    [0, "type ab"],
    [100, "delete"],
    [100, "delete"],
    [400, "paste \u4F60\n\u597D"],
    [500, "paste c"],
    [600, "return"],
  ]);
});

test("pastes letters where the keyboard would make Chinese of them, and together what came meanwhile", async () => {
  const { typing, said } = trial(false);
  const first = typing.write("b");
  await Bun.sleep(0);
  await Promise.all([first, ...["l", "u", "x", "\b", "e", "\u{1F916}", "\b", "s"].map((text) => typing.write(text))]);
  expect(said).toEqual([
    [0, "paste b"],
    [100, "paste lue\u{1F916}"],
    [200, "delete"],
    [500, "paste s"],
  ]);
});

test("pastes a long text whole, which keys could garble, and types a short one", async () => {
  const { typing, said } = trial(true, 5);
  await typing.write("abcd");
  await typing.write("hello there\n");
  expect(said.map(([, what]) => what)).toEqual(["type abcd", "paste hello there", "return"]);
});
