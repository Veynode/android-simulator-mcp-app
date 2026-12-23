import { expect, test } from "bun:test";

import { fromText } from "./from-page";

test("takes only what a page can say", () => {
  const up = { touch: "up", finger: 0, x: 4, y: -3 };
  expect(fromText(JSON.stringify(up))).toEqual(up as never);
  for (const wrong of ["{", "null", '{"turn":"1; reboot"}', '{"key":"down","code":1e12}', '{"do":"constructor"}'])
    expect(fromText(wrong)).toBeUndefined();
});
