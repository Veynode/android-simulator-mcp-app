import { expect, test } from "bun:test";

import { Typing } from "./typing";

test("keeps letters, keys and what is pasted so far apart that none overtakes another", async () => {
  let time = 0;
  const said: [number, number][] = [];
  const typing = new Typing((message) => said.push([message[0]!, time]), {
    now: () => time,
    sleep: (ms) => {
      time += ms;
      return Promise.resolve();
    },
  });
  await Promise.all(["a", "b\b\b", "\u4F60", "\u597D", "c"].map((text) => typing.write(text)));
  const [KEY, LETTERS, PASTE] = [0, 1, 9];
  expect(said).toEqual([
    [LETTERS, 0],
    [LETTERS, 0],
    [KEY, 100],
    [KEY, 100],
    [KEY, 100],
    [KEY, 100],
    [PASTE, 200],
    [PASTE, 600],
    [LETTERS, 1000],
  ]);
});
